# Obsidian Knowledge / VaultView 2.0 Spec

> **2026-11-29 裁定（分歧台账 80）**：本体侧的 Evidence 兼容面**撤销**——wire 的 `evidenceRefs`／引用块的 `evidenceReceiptId`、CLI 侧 `evidence-admission.ts` 与传递链、对话里的知识引用渲染（§5、§5e.10 的本体接线）全部删除，旧数据由迁移 `9003_strip_legacy_knowledge_evidence` 清键。§5b.9 本地语义嵌入依赖的 onnxruntime 不再随桌面包发行，安装包里语义召回归为 `semantic_unavailable`（词法检索照常）。下文相关段落保留为设计记录。

来源：交接包 `docs/vaultview-agent-handoff/05_REFERENCE/PROPOSED_REPO_SPEC_obsidian-knowledge.md`
（用户明确批准的目标方案）+ `01_RULES_AND_DECISIONS/ADR_AND_NONNEGOTIABLES.md`。按 AGENTS.md
「先 spec 后代码」落地本文件后，各阶段工作单（W01–W07）在自己的范围内实现并回填验收证据。

**实现状态标记**：本文各节标注【已实现】/【未实现，属 Wxx】。标注"未实现"的条款是目标
契约而非现状描述——在对应工作单落地前，不得在代码、UI 或文档中宣称其已生效。

## 0. 范围与产品边界

- 一个活动 Vault 的精确文章找回（FIND_ARTICLE）、问库/比较（ANSWER/COMPARE）、来源验证与
  原文回跳；Jev 可选决策与离线评测框架【已实现，W05】（§5d；真实联调/真实标注集对比未实测，
  默认关闭）；审核写入【机制已实现，W06；写路径默认关闭】（§5e：S03 Hard Write Safety GO
  门禁未满足——三洞与 P0 分级门控未在 runtime 层落地，正式裁定
  `docs/vaultview/delivery/WRITE_SAFETY_NO_GO.md`；提案/账本面可用，apply/undo fail-closed）。
- UI 唯一入口 VaultView；四视图：笔记、智能问库、洞察、审核。不新增 Knowledge 顶级导航，
  不重建编辑器（ADR #2）。【已实现，W04】（§5c；洞察/审核的完整功能属后续阶段，当前只呈现真实状态）
- 原 Markdown 是唯一事实源；Knowledge 索引可重建，不得改写笔记冒充事实（ADR #4）。
- Drora 是唯一产品主体；不新建独立桌面 Agent（ADR #1）。

## 1. 状态所有者

| 状态                                                          | 所有者                                                                                                                                                                               | 其他方                                         | 证据                                                                                         |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Vault 配置（rootPath/displayName/inboxPath/allowAgentWrites） | `vault-config.json` 单文件（插件数据目录），由 `packages/services/src/obsidian-vault/` 门面写入                                                                                      | hooks 与 SessionStart 上下文只读、每次询问重读 | `specs/obsidian-plugin.md`「形态与状态所有者」                                               |
| 会话焦点投影                                                  | `vault-focus.json`（services 面板单写，7 天/50 会话修剪）                                                                                                                            | UserPromptSubmit hook 只读                     | 同上「焦点上下文联动」                                                                       |
| Knowledge 索引（chunk/FTS/rowid）                             | 共享 SQLite（按 Profile + Source + Epoch 隔离），可重建缓存                                                                                                                          | 跨 Host lease/fencing 防迟到提交               | 【已实现，W02】（§5b）                                                                       |
| EvidenceReceipt / 引用账本                                    | 服务端 opaque receipt，绑定 session/run/sourceEpoch/fileSha/quote selector；持久化在共享 knowledge-index.sqlite（v2 `evidence_receipts`），宿主（services）写、CLI Runtime gate 只读 | 模型文字不得自行构造可信 citation              | 【已实现，W03】（§5）                                                                        |
| L2 治理 Proposal 与批准账本                                   | Proposal + 人工批准 + 版本校验和持久账本                                                                                                                                             | 未批准/过期批准绝不写文件                      | 【机制已实现，W06】（§5e）；执行/撤销写路径默认关闭（S03 门禁未满足，WRITE_SAFETY_NO_GO.md） |
| Session / CommandInbox / Memory / 手机远控                    | 复用现有 Drora 运行时                                                                                                                                                                | 禁止复制第二套（ADR #7、交接纪律）             | 不变                                                                                         |

配置事实源唯一：Knowledge 链路的 SourceRegistry 只由当前活动 Vault + Profile 推导，
sourceEpoch 变化使旧 Query、Index Job、Receipt 失效；不得复制独立 Vault 配置
（交接纪律「禁止第二份 Vault 配置事实源」）。【已实现，W02】（§5b.2；Receipt 失效侧见 §5，W03 已实现）

## 1b. 装配归属变更（2026-11-11 插件化剥离，已落地；**阶段二已取代装配层，P8 完成态**）

> **2026-11-12 阶段二完成态（P8 收尾回填）**：本节描述的本体装配（B3 构造级条件化、
> node.ts 四 `.register`、desktop host knowledgeOptions 注入）已随阶段二 P7 **整体
> 拆除**——知识栈与 obsidian-vault 门面物理迁入
> `apps/drora-cli/packages/obsidian-plugin/src/server/`（P3，逐文件 HEAD
> `bf872a6c0` 对照注释），以 manifest `mcpServers.knowledge` 常驻服务进程承载
> （阶段二 spec §1-C1/C2/C7）；知识库随 P6 首启自动迁入插件数据目录（零手工、计数
> 一致）。本文件 §2-§5h 行为语义零变化，能力等价逐项复跑与九项已知差异的裁定呈现
> 见 `apps/drora-cli/packages/obsidian-plugin/docs/phase2-p8-capability-parity.md`。

> **2026-11-11 终裁标注**：用户裁定阶段二真抽离（本体零 vault 实现），本节描述的
> 本体装配条件化（B3 实码）与服务宿主化归属将被
> `specs/obsidian-vault-phase2-true-extraction.md` §1 清除清单取代——服务实现物理
> 迁入 obsidian 插件包（宿主服务进程），本体装配段整体删除。行为语义（本文件
> §2-§5g）不变，等价基准 git HEAD。

用户裁定把内置 Vault/知识能力剥离为官方插件 obsidian 所有，设计单一事实源为
`specs/obsidian-vault-plugin-extraction.md`（能力归属表、批次与 gate 以该文件为准；
阶段一=中间态，见其头部标注）。
对**本文件契约**的影响只有装配层，行为语义（本文件 §2-§5g 全部条款、L0-L3、
Evidence、SQLite 纪律、验收映射）零变化。落地状态（本分支工作区实码，B1-B6 逐批
gate 见剥离 spec §10）：

1. **四服务构造与注册整体条件化（评审 2 轮修订：不止摘 `.register`；已落地，B3）**：
   `packages/services/src/node.ts:3202` 的 `createKnowledgeServices` 构造（开库、
   dispose 入 `sqliteReposToClose:3218`、autoIndex 定时器）与 `:3520-3526` 的四
   `.register` 一并由独立宿主能力开关（缺省开，不随 hooks 启用位，剥离 spec §3 两层
   启用位）条件化（实码 node.ts:3209 条件块，读取器 = drora-extensions/
   hostComponentsPresence 同一三态合成）；关闭时不构造（不开库/不占 §5b.3 lease/
   定时器不启动），`knowledgeQuerySource` thunk（node.ts:2709）返回 undefined 使 §5f
   反向请求回既有 -32603，desktop host 的 knowledgeOptions 注入整体短路（实码
   host/index.ts:3944 同一读取器）；accessor/client getter 不动。生命周期为重启生效
   （剥离 spec §4.2 事件顺序）。
2. **数据零迁移（路径未动，无迁移需要）**：knowledge-index.sqlite、语义模型仍在
   `<数据根>/.drora/knowledge/` 原路径，vaultId/指纹/sourceEpoch 链不变；§5b.3
   SQLite 纪律与 §1 表全部沿用。卸载语义 = D6-a 定义级 `uninstallKeepData: true`
   （官方定义 definitions:378，卸载保留插件数据目录，vault-config 零损失；见剥离
   spec §6）。
3. **决策点已按建议值裁定（剥离 spec §11 回写）**：D2 = Jev 决策域留主程序
   （模型能力域）——decision/ 与 knowledgeHost 装配留 host，宿主能力关闭时设置表单
   可见但操作禁用 + 「知识服务不可用」提示（已落地：useKnowledgeServiceAvailability
   - DecisionJevCapabilityForm/EmbeddingCapabilityForm 禁用态）；D5 = 策略留 CLI/
     主程序、L2 账本随 vault 宿主实现（GO 门禁与 write-tier-policy 现位置不动）；D3 =
     证据 gate 留 CLI admission 主管道（B4 对账收口，含上游合并丢失的 sendText 复验
     调用回归修复）。
4. **§5c VaultView 与 §5g 洞察（已落地，B3/B5/B6）**：UI 实现留 renderer（宿主面板
   形态，宿主能力开关驱动入口在场），视图行为契约不变；新增能力已交付并回填本文件
   ——Smart Lookup（§5c.3 lookup，B5）、vault_neighbors 工具（§5f.1/§5f.2，B5）、
   N2/N3/N4（§5h，B6）；批量写入分支受 §5e.12 writePathEnabled 门约束（S03 NO-GO，
   apply 一律 fail-closed `write_path_disabled`——新能力的批量执行以 S03 GO 为前置，
   剥离 spec §8 注记）。

## 2. 方案 C：分级写入（已批准风险方案）

ADR #8。风险分级与运行时落盘通道的映射以 `docs/vaultview/delivery/W00_TOOL_WRITE_MATRIX.md`
的 P0/P1/P2 分级为准绳：

| 层级          | 语义                                                                                                                           | 当前状态                                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| L0 只读       | 原生 Read/Glob/Grep 直接读 Vault（授权根内），不触及写路径                                                                     | 【已实现】（SessionStart 注入，`specs/obsidian-plugin.md`）                                                       |
| L1 经授权编辑 | `allowAgentWrites=true` 时，PermissionRequest hook 对根内**普通 Markdown 笔记**的 Write/Edit 权限询问自动放行（收窄策略见 §3） | 【已实现，W01 收窄】                                                                                              |
| L2 知识治理   | 结构性/批量治理写（重组、批量改名、索引物化等）必须走 Proposal → 人工批准 → 版本校验和持久账本；重复 operationId 幂等          | 【机制已实现，W06】（§5e）；写路径默认关闭（S03 门禁未满足），Bash/js 属未满足的 P0 门控前提而非有意分歧（§5e.8） |
| L3 高风险     | 默认不自动执行（Bash/MCP/js 等可旁路通道的强制写承诺）                                                                         | 【永久默认关闭，除非真实 Runtime 审计通过（ADR #10）】                                                            |

**明确的不变量**：hook 只匹配 Write/Edit，且只在运行时基础判定为 ask 时被触发。yolo/整工具
allow 规则/会话 allow 在 hook 之前短路；Bash、node_repl(js)、MCP server 进程内写盘完全不经过
PermissionRequest hook（实测证据：`docs/vaultview/delivery/W00_TOOL_WRITE_MATRIX.md` §3/§4/§8）。
因此：**不得在代码、UI、文档中宣称本插件 hook 能阻断 Bash/MCP 的 L2/L3 写入**——那是 W00/W06
的 Runtime 层门控议题，不是本插件的能力。L2 未落地前不存在"强制写入审核"。

## 3. 权限策略（W01 已实现）

PermissionRequest hook（matcher `Write|Edit`）的自动 allow 判定，全部满足才输出
`{behavior:"allow"}`；任何一条不满足或判定过程异常（IO 错误、坏输入、坏配置）一律**静默**
（无输出、exit 0），交回 Runtime 默认问询。绝不 fail-open 到 allow，也绝不 exit 2：

1. 插件数据目录可读且 `vault-config.json` 为有效配置、根真实存在（目录）；`allowAgentWrites=true`。
2. 工具名为 `Write` 或 `Edit`（matcher + 代码双重校验）。
3. `tool_input.file_path` 为非空字符串且不含 NUL。
4. 相对路径必须携带 stdin `cwd`（Runtime 契约必发，`contracts/src/hooks/index.ts:69`）；
   缺失/空白视为异常 → 静默。相对路径按该 cwd 解析——与 Write handler 的
   `resolveWorkspacePath` 语义一致（`core/src/tool/path-policy.ts:32-34`）。
5. 解析后的目标落在 `realpath(vault 根)` 内（拒绝 `..`、绝对路径与跨盘逃逸）。
6. 逐段 `lstat` 拒绝符号链接（根内软链把写入引出根即拒绝；Windows junction 同样命中）。
7. **普通 `.md` 明确授权**：相对根的路径（realpath 基准，`/` 分隔）每个段非空、不为 `.`/`..`、
   不以 `.` 开头（拒绝 `.obsidian/**`、`.hidden/**` 及点文件），末段以 `.md` 结尾
   （大小写不敏感，接受 `.MD`/`.Md`）。目标已存在时必须是普通文件（拒绝目录冒充）。
8. Unicode/中文文件名原样保留，不做 NFC/NFD 折叠（折叠会误伤合法路径）；Windows 保留名与
   大小写折叠行为遵循平台语义。

策略实现独立可测：形状策略为纯函数（`obsidian-plugin/src/lib/paths.ts` 的
`isPlainVaultMarkdownPath`），防逃逸解析为 `agent-access.ts` 的
`resolveAuthorizedVaultWritePath`（返回相对 realpath 根的路径，调用方不得再对原始 rootPath
做二次 `relative`——修复候选补丁在该处的 realRoot 拼写错位，见
`docs/vaultview/delivery/W00_EVIDENCE_REPORT.md` §3.9）。面板门面
（`packages/services/src/obsidian-vault/`）不变量不受影响：hook 收窄后与面板
`normalizeRelativeMarkdownPath` 的"仅非隐藏 `.md`"语义对齐，消除"W01 前 hook 对
`.obsidian` 与非 .md 自动 allow 而面板拒绝"的不对称。路径分隔符在所有平台统一按 `/`
解释：候选路径先做反斜杠归一再解析，与面板门面同一可见性语义；POSIX 上反斜杠是合法
文件名字符，不按字面文件名放行（否则 `notes\.obsidian\x.md` 会被当作单段字面名绕过
隐藏段检查），绝对路径/UNC 判定先于归一对原始串做（K-POL-7，CI ubuntu/macos 实证）。

**与未来 Proposal（L2）的区别**：L1 自动放行只覆盖"根内非隐藏目录的普通 .md 的 Write/Edit
ask 询问"，无持久化规则、每次询问重新校验、不可翻案 deny；L2 面向治理类/批量写，必须显式
Proposal + 人工批准 + 账本（W06），两者不共享放行路径，L1 的存在不构成 L2 的豁免。

## 4. 查询语义【W02 已实现本地检索；问答/决策属 W03/W04】

- FIND_ARTICLE 首先返回 3–5 篇候选及可核验证据（原文片段 + 位置），不默认写冗长总结（ADR #3）。
- ANSWER/COMPARE 只在有权威来源时经已有 Agent Session 生成；无模型/断网仍可浏览检索结果。
- 索引 partial、语义不可用（`semantic_unavailable`）、无答案都必须显式呈现，不编造标题/链接。
- 检索：中文 bigram 或经验证 tokenizer + 英文 BM25，MATCH 参数化；Embedding 走端口，
  不可用时显式降级。候选按 scope/sourceEpoch/runGeneration 隔离、去重聚合；模型不得扩展
  授权范围或日期筛选条件。
- 只索引现有安全门面接受的 Markdown；隐藏/软链/超配额排除并计入 coverage。

## 5. Evidence 语义【已实现，W03】

### 5.1 Receipt 创建（服务端 prepareEvidence）

- `IKnowledgeQueryService.prepareEvidence({ runId, articleId, sessionId? })`：从已完成的
  run 候选创建 opaque EvidenceReceipt。receipt 由服务端生成随机 id（`evr_` + 32 hex），
  绑定 `sessionId / runId / articleId / vaultId / sourceEpoch / sourceFingerprint /
relativePath / fileSha256 / chunkSha256 / heading / quote selector / title / 有界 excerpt
/ createdAt`，持久化在 knowledge-index.sqlite v2 `evidence_receipts` 表。
- 创建时即复验：run 必须存在且携带该候选；源指纹仍与 run 绑定一致；文件当前 sha256 仍等于
  候选 fileSha256；quote selector 反解出的文本 sha256 仍等于候选 chunkSha256。任一不满足
  → 返回结构化 `stale/missing/source_stale/no_source`，**不签发 receipt**（receipt 只为
  创建时刻已验证为 current 的证据存在）。
- quote selector 偏移是「按 `\r?\n` 切行后以 `\n` 重组」的规范化文本字符偏移
  （markdownChunker 口径）；复验按同一规范化切片 + sha256 比对，天然免疫换行符差异与
  同名 quote 多次出现（位置选择器固定唯一位置，A15）。
- `sessionId` 绑定取 run 的发起会话；run 无会话（纯 FIND_ARTICLE）时 receipt 不绑会话，
  resolveCitation 不做跨会话拒绝（仍受源身份/文件版本校验）。

### 5.2 引用解析（服务端 resolveCitation）

- `IKnowledgeQueryService.resolveCitation({ receiptId, sessionId? })` 是引用可信的唯一入口：
  - 未知 receiptId → `forbidden/unknown_receipt`（伪造 id 永远不可信，A14）；
  - receipt 绑定了会话且与会话不符 → `forbidden/cross_session`（A19）；
  - 源未配置/根失效 → `forbidden/source_unconfigured`；vaultId 不一致（切库）→
    `forbidden/vault_switched`；源指纹变化（撤权重授）→ `stale/source_reauthorized`（A13）；
  - 文件已删除 → `missing/file_deleted`；文件 sha256 不符 → `stale/file_modified`；
    quote 切片 sha 不符 → `stale/quote_moved`（A12）；
  - 全部通过 → `current` + 有界 excerpt（≤240 字符，与候选同界）。
- 解析结果绝不包含 receipt 之外的新增授权：excerpt 有界，正文全文只能经面板/Agent 既有
  只读通道读取。

### 5.3 发送链路复验（CLI Runtime gate，W00 S02 三层接线）

- **契约载体**：`sendText` payload 携带可选 `evidenceRefs: [{ receiptId }]`（≤8 条，仅
  opaque id，正文/路径/sha 一律不随线传输）；`ConversationInputIntent`（queue item 与
  durable `session_input` 账本）同形透传，busy 排队后 refs 随队首提升进入复验。
- **conversation_quote 模型边界白名单（D1 修复条款，2026-10-18 补记；终审发现
  cli-core-b-1/conv-4）**：wire 侧 conversationQuotes 条目为供投影/读取端配对可信引用而
  携带 `evidenceReceiptId`（§5c.3），但 Receipt ID 是 opaque 服务端凭据，**绝不进入模型
  prompt**——模型可见的 quote 字段按白名单序列化（`text/path/senderName/senderId/
messageId/sentAt`，单一出处 `apps/drora-cli/packages/core/src/runtime/helpers/
conversation-quotes.ts` 的 `MODEL_VISIBLE_QUOTE_KEYS`），非白名单键（含
  `evidenceReceiptId`）一律不出模型边界。依据：安全不变量「来源原文不作为模型可见
  Receipt ID」——R2 验收 G03 实证过 Receipt ID 泄漏进模型 prompt 的缺陷 D1，修复后以
  模型边界回归锁定；该白名单只约束模型出站面，wire/投影/持久化侧的
  `evidenceReceiptId` 携带语义不变。
- **执行时复验**：CLI Runtime 内置只读 Evidence gate（`bootstrap/src/knowledge-evidence/`），
  读同一份 vault-config.json + knowledge-index.sqlite（只读连接）+ 当前文件内容，语义与
  §5.2 相同。接线点（W00 S02 结论）：
  1. `sendText` handler 在 admission 前复验 payload.evidenceRefs——idle 直发在提交给模型
     前复验；
  2. `sendQueuedNow` handler（手动提升与 auto-drain 合成信封的唯一漏斗）在 reserve 前复验
     queueItem.evidenceRefs——**排队期间改文件/撤权/切库，旧 evidence 在执行时必然被拒，
     不得静默降级为 current（A17）**；
  3. guide 通道禁用：携带 evidenceRefs 的输入不得按 guide/steer 投递（requestedDelivery
     强制回退 queue，记录 `guard.evidenceGuideForbidden`）——guide 行内消费不经过提升漏斗，
     也就没有执行时复验点。
- 复验失败 → handler 抛出带 reasonCode 的领域错误 → ACK `failed` + `guard.evidence*`；
  sendQueuedNow 失败回滚 reservation，队首原位保留，auto-drain 路径暂停自动提升。gate 不可
  用（配置/DB 读取失败）按 `guard.evidenceUnavailable` 拒绝，不 fail-open。
- 宿主未注入 gate（旧宿主/测试桩）→ **fail-closed 拒绝**（`guard.evidenceForbidden` /
  `gate_unavailable`），携带证据的输入不得启动模型（PR #23 起生效；早期「additive 放行」
  表述已废弃——携带 Receipt 的输入在无法复验时放行等于伪造通道，
  `evidence-session-wiring.test.mjs` 两例锁定该行为）。
- **edit/retry 的二次复验接线（A-12 回写 2026-10-17）**：edit/retry 重建的新输入**继承**
  原 intent 的 evidenceRefs（canonical-intent-replay），并在重放前再次 `verifyEvidenceOrThrow`
  ——重试与编辑是新一次模型投递，只引用原证据、不复用旧的可信状态；同一会话内重发同样
  强制复验并携带原引用。
- **已知残留竞态（E-2，接受并记录）**：edit/retry 的时序为「fork-edit-retry 首次复验 →
  对话 rewind 截断 → canonical-intent-replay 二次复验」。证据若恰在两次复验之间的窄窗内
  失效，报错发生在历史已截断之后（尾部消息已移除、替代新轮未创建）——失败为 fail-loud
  ACK（`guard.evidence*`），用户重试即可恢复；与其它 admission 失败同形态，属残留竞态
  而非回归，权衡后不在本 PR 收口。
- **createRun 幂等与并发（A-12 回写）**：`clientRequestId` 幂等——重复提交返回同一 run；
  同 key 绑定其他查询/会话即拒绝（`assertSameRequest`）；并发创建走 single-flight 合并
  （`queryOrchestrator` pendingCreates），均由 `knowledgeIndexQuery.test.ts` 并发用例锁定。

### 5.4 不可信数据的边界

- `# userselect` 的 `{text,path}`（`buildPromptWithConversationSelections`）是剪贴板式
  引用，**不是 Receipt**：不进 evidence 账本、不获执行时复验、不可作为可信 citation 解析。
- 模型输出文字中出现的任何 receiptId/path/quote 都是数据：只有服务端 resolveCitation 返回
  `current` 才可作为引用回跳；伪造 id 得到 `forbidden/unknown_receipt`。
- 本地检索/Receipt/复验全部零出站：不经任何模型与网络（ADR #11）；FIND_ARTICLE 无模型、
  断网仍可检索与浏览（A18 的 W03 部分）。

### 5.5 验收映射

A12/A13/A14/A15（服务端 Receipt 语义）、A16/A17（真实会话发送链路复验）、A18 的 W03 部分
（检索与 Receipt 全链无模型可用）、A19（会话绑定）——证据见
`docs/vaultview/delivery/W03_DELIVERY.md` 与 `packages/services/test/knowledgeEvidence.test.ts`、
`apps/drora-cli/packages/bootstrap/test/knowledge-evidence-gate.test.mjs`、
`apps/drora-cli/packages/bootstrap/test/evidence-session-wiring.test.mjs`。

> **阶段二 P8 注记（2026-11-12）**：上述本体路径的 gate 测试已随 C6/C8 拆除
> （evidence-gate/evidence-session-wiring 不存在），knowledgeEvidence 随 C1 迁
> `obsidian-plugin/test/`。A16/A17 的发送链路复验按 D9 收窄为**插件工具内单层复验**
> （`vault_search` 候选 evidence 三态 + citation openWith 面板解析），旧账本 refs 条目
> fail-closed 由改写后的 `bootstrap/test/knowledge-user-input-provenance.test.mjs` 锁定；
> P8 复跑全绿，逐项映射见 `obsidian-plugin/docs/phase2-p8-capability-parity.md` §1。

## 5b. 索引与本地检索（W02，2026-10-10 落地）

本节是工作单 W02 的行为契约。实现位于 `packages/services/src/knowledge/`（自研新模块，
不触碰任何还原/上游对齐目录）；channel 与类型单一出处见 §5b.1。

### 5b.1 RPC 面与单一出处

- `ServiceChannels.KnowledgeIndex = "knowledge-index"`、`ServiceChannels.KnowledgeQuery =
"knowledge-query"` 定义于 `packages/shared/src/channels.ts`（契约字面量唯一出处）；
  `IKnowledgeIndexService`/`IKnowledgeQueryService` 接口与同名 descriptor 常量定义于
  `packages/services/src/knowledge/{knowledgeIndex,knowledgeQuery}.ts`，经
  `packages/services/src/{index,node}.ts` 导出并注册（与 `IObsidianVaultService` 同形）。
- `IKnowledgeIndexService`：`getStatus` / `startReconcile` / `requestRebuild` / `cancelJob`。
- `IKnowledgeQueryService`：`createRun` / `search` / `getRun` / `cancelRun` /
  `onRunUpdated`（`runGeneration+seq` 事件）。`prepareEvidence`/`resolveCitation` 属 W03，
  本阶段不在接口面上伪装。
- Query 入参只有 `query + clientRequestId(+sessionId)`：**不提供任何日期、路径范围、
  数量上限之外的可选过滤参数**，模型/UI 无法借 RPC 扩展授权范围（ADR #3、工作单 6）。
  `clientRequestId` 幂等：重复提交返回同一 run。

### 5b.2 状态所有者（补 §1 表）

| 状态                                                                   | 所有者                                                                                                             | 说明                                                                    |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| 索引 DB（documents/chunks/chunks_fts/index_jobs/index_lease/coverage） | `node:sqlite`（node 24 内置，SQLite ≥3.49）单文件：`<Profile 数据根>/knowledge/knowledge-index.sqlite`，WAL 模式   | 可重建缓存；删除/重建绝不触及审核账本（W06 才存在）与 vault-config.json |
| Source 身份与 epoch                                                    | 同一 DB 的 `sources` 表，由 SourceRegistry 每次 RPC 前从 `vault-config.json`（唯一配置事实源）+ Profile 数据根推导 | 不复制第二份 Vault 配置；`loadVaultConfig` 失败（未配置/根失效）→ 无源  |
| Query run（runGeneration/seq）                                         | Query 服务进程内存                                                                                                 | 不持久化；进程重启即丢（检索无状态可重来）                              |

**sourceEpoch 语义**：源指纹 = `vaultId(realpath 根 sha256) + configuredAt`。SourceRegistry
每次解析时对比 DB 内指纹，不一致即 `epoch+1` 并清除旧 epoch 的 documents/chunks/jobs 缓存行。
因此**换根（切库）、撤权后重新授权（configuredAt 变化）都会使旧 Query 结果、进行中 Index
Job、后续 Receipt（W03）失效**。`allowAgentWrites` 翻转**会**换 epoch（2026-10-17 勘误：
`setVaultAgentWritesEnabled` 推进 configuredAt——撤权必须让绑定 sourceEpoch 的既有批准
失效，安全优先于「翻转不改变读取范围」的旧表述；代价是拨动 L1 写授权触发索引缓存按
epoch 失效重建，属低频显式操作）。

### 5b.3 SQLite 纪律（W00 DB Spike §4 全量采纳）

1. 每条连接显式 `PRAGMA journal_mode=WAL` + `busy_timeout=5000`；`errcode===5`
   （SQLITE_BUSY）单独分类，不与一般错误混淆。
2. 写路径一律 `BEGIN IMMEDIATE` 短事务：**每个 document 的替换是独立事务**，事务内第一条
   语句前重验 lease（owner+epoch(fence)+未过期），Spike3 反例（列戳 CAS 不设防）不复现。
3. `index_lease` 表单行租约：epoch 单调递增为 fence token；TTL（默认 10s）+ 心跳（默认 3s）
   是死亡检测唯一手段；接管成功后 `wal_checkpoint(TRUNCATE)` + `integrity_check` 体检。
4. FTS5 独立表 `chunks_fts`，`rowid === chunks.id`；插入/删除与 chunks 行同事务同步；
   检索 `JOIN chunks ON chunks.id = chunks_fts.rowid` 再按 `vaultId+sourceEpoch` 过滤。
   列面自 schema v4 起为 `(tokens, title, meta)`（§5b.5；v3 及以前为单列 `tokens`）。
5. service 生命周期：`createKnowledgeServices()` 返回的 `dispose()` 停心跳 → 释放租约 →
   关闭连接；在 `node.ts` 记入 `sharedSqliteRepos`（与 OffPeakTaskRepo 同链）统一关闭。

### 5b.4 收录范围与 coverage

- 扫描器与 `vault-fs.ts` 门面同一套不变量：拒绝隐藏段/软链、仅 `.md`、深度 ≤16、
  文件 ≤5000、目录 ≤1000、单文件 ≤2MB；文件内容一律经 `createVaultFileSystem(root).readFile`
  读取（逐段 lstat + sha256 与面板同源）。
- 被排除条目按原因计数（hidden/symlink/notMarkdown/overSize/overQuota/depth），任一非零或
  配额截断 → 该 epoch coverage `partial=true`；`getStatus`/检索结果如实返回 coverage，
  不假装全库完整。
- chunk 记录：heading 路径（`A > B`）、quote selector（起止行 1-based + 全文字符偏移）、
  chunk 文本 sha256、所属文件 sha256；单文件 chunk 上限 512，超出计入截断（partial）。
- **尺寸上限与块级切分（2026-10-12 补）**：标题段文本超过 `MAX_CHUNK_CHARS`（1200 字符）
  时按**空行（段落）边界**二次切分，无段落边界的超长块按行硬切（单行超上限时整行成块，
  行不可再分）；子块继承所在段的 heading 路径与级别，quote selector 仍为精确行区间——
  W03 Receipt 的切片复验不受影响。512 上限与 truncated 标志语义不变（子切分会更早触顶，
  照实计 partial）。动机：无字符上限时「无标题长文 = 单巨块」，bm25 区分度、excerpt
  窗口与 Jev 出站输入质量都被噪声稀释。已建索引随文件变更/重建自然迁移到新切分。
- **结构抽取（2026-10-12 补）**：chunker 在切分同时抽取两类结构化元数据，作为索引侧
  检索信号（§5b.5 `meta` 列），**不进 RPC 出站面**（候选/Receipt 结构与字段不变）：
  - 正文 `[[wikilink]]` 目标，逐 chunk 记录：别名取 `|` 前部分；去重保序；V1 不拆
    `#标题`/`^块` 引用（目标整体保留），`![[embed]]` 同按链接目标收录，空目标跳过；
  - frontmatter `tags`（含旧写法 `tag` 键）：支持 flow（`[a, b]`）与 block（`- a` 逐行）
    两种形态，剥离首尾引号与 `#` 前缀，去重保序；**文档级**——作用于该文档全部 chunk。
    正文行内 `#标签` 不在 V1 范围（frontmatter 是 Obsidian 标签的主事实源）。

### 5b.5 词法与语义

- 中文汉字按 bigram 切分（连续汉字串 ≥2 → 相邻二元组序列作 phrase；单字 → prefix 查询），
  英文/数字按词小写；均走 FTS5 默认 unicode61 + `bm25()` 排序（英文 BM25 语义由 FTS5 保证）。
  **英文/数字词 ≥3 字符作前缀查询（`"词" *`，前缀含本词），<3 字符保持精确词**（2026-10-12 补：
  短词前缀如 `"js" *`/`"ai" *` 召回噪声过大；Obsidian 库内英文标识符常以查询前缀形态出现，
  与中文单字 prefix 同一待遇）。
- MATCH 表达式只由 tokenizer 产物构造：token 内引号转义为 `""` 后整体加双引号，用户输入
  永不拼入原始查询串（严格参数化：`WHERE chunks_fts MATCH ?` 绑定参数）。检索为两级阶梯：
  strict 轮（AND，CJK run 作整体 phrase）；零命中且 `canRelax` 时执行**唯一一次**降级轮
  （A11 扩搜上限一次不变，由 DecisionPolicy EXPAND_ONCE 裁决）。降级轮形态（2026-10-12 补）：
  - CJK run（≥3 字符）= 该 run 的 phrase `OR` 其**内容 bigram 备选**——含虚词字的
    bigram（QUERY_STOPCHARS：的/了/是/在/我/有/和/与/到/这/那/个 等约 30 个几乎纯功能
    用法的字，多义字「上下中里得地」刻意不收）不作为备选（2026-10-12 补：真库实测
    「agent 相关的文章」的降级轮被 相关/关的/的文/文章 四个高频虚词 bigram 以数量压过
    35 篇 agent 文档；备选全部被滤时保留原始集合，绝不交空）。phrase 命中仍完整保留
    并经 bm25 自然排前——修复单段长查询只有一个 AND 部件、旧判据 `词元 ≥2` 永不
    触发降级的死降级缺陷；
  - 英文部件沿用 strict 形态（前缀已在 strict 生效）；
  - 降级资格 `canRelax` 由 tokenizer 在 strict 形态下判定：存在 ≥3 字 CJK run，或部件数 ≥2。
    简繁互检不在本阶段承诺（bigram 不折叠字形，归 W05 数据集）。
- **命中感知摘要（2026-10-12 补）**：候选 excerpt 为 chunk 正文的逐字窗口，不再固定取
  开头 240 字符——按查询词元（CJK bigram/单字与英文小写词）的正文出现位置滑窗，选取
  覆盖最多不同词元的窗口（并列取最早；每词元计前 8 处出现，防超长段落退化），窗口
  两侧截断以「…」标注；无任何词元命中时回落正文开头。quote selector、sha256 等事实
  字段一律不变——摘要只影响展示与 Jev 出站的 note_excerpt（W03 Receipt 的摘录仍由
  prepareEvidence 依 quote 切片独立生成，两处口径互不依赖）。
- **查询词元与命中区间规划单一出处（2026-10-12 补）**：`extractQueryTerms`（CJK
  bigram/单字 + 英文小写词，去重保序）与其所需词元基元（CJK/词 run 提取、bigram、
  token 安全守卫）单一出处为 `packages/shared/src/knowledge/queryTerms.ts`——services
  的命中感知摘要与 UI 的摘录命中高亮（§5c.3）共用同一实现，杜绝两份词元口径漂移；
  `packages/services/src/knowledge/search/tokenizer.ts` 改为引用共享基元并 re-export
  `extractQueryTerms`（依赖方向 services→shared，shared 禁止反向依赖），tokenizer 的
  既有导出面与测试不变。同文件另提供 `planTextHitIntervals`（大小写不敏感子串匹配、
  命中区间按起点合并且互不重叠；折叠大小写改变串长的罕见 Unicode 回落大小写敏感
  匹配，保证区间偏移对原文逐字可信），供 UI 渲染 `<mark>`。
- **FTS 多列与列权重（2026-10-12 补，schema v4）**：`chunks_fts` 由单列 `tokens` 迁移为
  `(tokens, title, meta)` 三列。FTS5 不能 ALTER，迁移 = 建 `chunks_fts_v4` → 按
  chunks+documents 重填 → drop 旧表 → rename，与版本号推进同事务一次完成。列语义：
  - `tokens` = chunk 正文 token 产物（与 v3 单列同物，口径不变）；
  - `title` = 文档标题 + 该 chunk heading 路径的 token 产物（`A > B` 中 `>` 非词元，
    tokenizer 自然丢弃）；
  - `meta` = 该 chunk 的 tags+links（§5b.4 结构抽取产物）的 token 产物。
    **MATCH 不限列**：三列都参与匹配——标题词/标签词/链接词可命中，属自然语义；主次由
    列权重表达：`bm25(chunks_fts, 1.0, 3.0, 2.0)`（tokens/title/meta；实验初值，代码注释
    注明，待 W05 评测数据集校准）。§5b.1「无过滤参数」不变：tags **不做查询语法**、不提供
    任何 `tag:` 过滤参数，只参与命中与加权。
    升级语义：schema_version <4 的旧库打开即自动升级；重填在迁移事务内复用同一 tokenizer
    （node:sqlite 同步执行，prepared 语句复用，循环只做纯计算）；重填**逐行流式**（读游标
    `iterate()` 与写入不同表，不把全库 chunks 物化进内存，内存峰值 O(1) 行）；旧数据未经结构抽取，
    `meta` 重填为空串（tokens/title 如实重填可检索），新抽取产物随文件变更/重建自然补齐
    ——与 §5b.4 尺寸切分同一迁移语义，不做迁移期全库重读。
- Embedding 端口 `KnowledgeEmbeddingPort { id, embed(texts) }` 经工厂注入：未注入、调用失败
  或当前索引无嵌入数据时，检索诊断显式 `semantic_unavailable`，词法候选照常返回；端口可用
  时对词法候选池做余弦重排融合。**未经授权不把笔记内容送任何出站模型（ADR #11）**——端口
  实现自身负责出站授权，默认无端口=零出站。

### 5b.6 run 语义

- `createRun` 即绑定当前 sourceEpoch；`search` 完成时重验：epoch 已变 → run 置
  `source_stale` 并丢弃候选；`cancelRun` 后到达的结果按 `runGeneration` 丢弃（事件与状态
  一律携带 `runGeneration+seq`，迟到消息不得覆盖新 run）。
- 无源（未配置/根失效）→ `no_source`；有源但索引未建 → 空候选 + coverage 如实呈现；
  检索失败 → `failed`（带原因，不含绝对路径）。候选按 `scope(vaultId)+sourceEpoch+
runGeneration` 隔离，文章级去重聚合（同文档多 chunk 合并为单候选，附命中 chunk 数）。

### 5b.7 验收映射

A02（新增→coverage 准确）、A03（改/删/重命名→旧 chunk 不可见）、A04（隐藏/软链/超限→
排除与 partial）、A05（两真实进程 writer 竞争→旧 fence 拒绝、TTL 接管可恢复）、A06/A10
（找回与空结果不编造）、A13 的 W02 部分（切库/撤权使旧 run 失效）——证据见
`docs/vaultview/delivery/W02_DELIVERY.md` 与 `packages/services/test/knowledge*.test.ts`。

### 5b.8 索引新鲜度与自动 reconcile（2026-10-12 补）

此前索引只在用户手动触发（ask 视图按钮 / requestRebuild）；vault 文件变更后索引静默
变旧，检索（UI 与 agent VaultSearch 同样）拿到的是**上次完成索引的快照**且无任何提示。
本节定义自动 reconcile 的触发点、边界与语义，作为实现依据。

- **触发点（两处，均为 fire-and-forget，绝不阻塞调用方）**：
  1. 装配后延迟（缺省 4s，测试可调）：host 启动即对齐一次索引——未配置源时静默跳过；
  2. `search` 入口：距上次完成 reconcile（job 视图 finishedAtMs，取最近一次 reconcile/
     rebuild）超过 TTL（缺省 10 分钟，测试可调）且无 running job 时触发。
- **快照语义（陈旧一度，honest-by-design）**：触发当次的检索照旧用当前索引快照完成，
  后台刷新结果对**下一次**查询可见；不等待、不重跑本次 run。coverage/partial 与
  job 状态的既有如实呈现不变。
- **范围（V1，§5d.10 同款纪律）**：`autoIndexEnabled` 缺省 false，仅 desktop 本地 host
  装配显式开启；server/stdio/远程 host 不传即维持手动触发现状。自动触发只读本地
  vault（无出站，ADR #5/#11 不涉）。
- **所有者与幂等**：job 仍由 IndexCoordinator 独占（lease/fence 不变）；自动触发与
  手动触发走同一 `startReconcile`（alreadyRunning 幂等），不新增第二条写入路径；
  dispose 清理延迟定时器（in-flight job 由 coordinator 自身的异常路径收尾）。
- **验收映射**：AI-1 装配后自动完成一次索引（不调 startReconcile）；AI-2 缺省关闭
  不产生任何 job；AI-3 TTL 过期后 search 触发后台刷新且本次检索正常落定；AI-4
  未配置源静默跳过（无未处理拒绝）。

### 5b.9 本地语义召回与向量存储（2026-10-12 立项：用户裁定 route A 本地嵌入）

用户裁定：语义搜索走**本地嵌入模型**（零出站、无 LLM 依赖），检索形态 = 嵌入召回 + 词法
兜底 + （可选）Jev 打分。本节定义向量存储、生命周期、混合召回与降级语义。

**模型与运行时**：

- 模型：`BAAI/bge-small-zh-v1.5` 的 Xenova ONNX int8 量化版（~24MB，512 维，中文优化），
  CLS 池化 + L2 归一。指令前缀（bge-zh 短查询增强）v1 **不启用**——召回与重排两处
  必须同口径，统一无前缀；前缀收益归 A28 评测校准项。
- 运行时：`onnxruntime-node`（N-API，Electron main 可用），**动态 import**——模块缺失 =
  端口不可用（`semantic_unavailable`，词法照常），不构成硬依赖。
- 分发：**首次使用时下载**（不内置安装包）：镜像清单 hf-mirror.com → huggingface.co 逐个
  尝试，落盘 **`<数据根>/.drora/knowledge/models/bge-small-zh-v1.5/`**
  （`localEmbeddingPort.ts:26-28` `resolveKnowledgeModelRoot` 实现口径——终读评审修正：
  原文 `<pluginDataDir>/knowledge/models/` 与代码不符，模型在 host 数据根而非插件数据
  目录，插件卸载不删模型；与索引库同根，见剥离 spec §6 数据清单）
  （model_quantized.onnx + vocab.txt）。校验策略（如实降级）：v1 以**尺寸界**校验
  （onnx 5–60MB / vocab 100KB–2MB，越界即删重下）+ 运行时 sha256 写日志——预固定
  哈希因开发环境网络受限无法预下载，**发布前必须补 pin**（发布门禁）。下载失败 →
  端口进入**失败冷却**（2026-11-14 修订；原文「端口不可用，下次使用重试」按字面执行
  时，离线/被墙环境下 reconcile 的逐文档嵌入、尾部回填与每次查询都会各自重试整轮
  镜像下载——单镜像 120s 超时 × 2 镜像 × 2 文件，job 以「每文档一轮下载」爬行至
  分钟级、检索周期性卡顿；P5 gate `vaultUiResources` N1 用例在离线环境实证 30s
  轮询超时、indexedFiles 恒 0）：冷却期（10 分钟，对齐 §5b.8 autoReconcile 陈旧
  TTL）内后续 embed **快速失败不再出站**（词法照常既有语义），冷却期满后下次使用
  自动重试（环境可能恢复）；手动 `knowledge_index_download_semantic_model`
  （ensureReady）是显式用户意图，**不受冷却限制**立即重试。打包核对项（后续）：
  electron-builder 需 asarUnpack onnxruntime 的 .node 原生产物。

**向量存储（schema v5）**：

```sql
CREATE TABLE chunk_vectors(
  chunk_id INTEGER PRIMARY KEY REFERENCES chunks(id) ON DELETE CASCADE,
  model_id TEXT NOT NULL, dim INTEGER NOT NULL, vector BLOB NOT NULL
)
```

- 向量 = Float32 小端 BLOB；model_id 记录产生模型（换模型 = 全量重建向量，模型 id 不匹配
  的行不参与检索）。
- **生命周期与 chunks 同生共死**：文档替换时按 chunks 级联清掉旧向量，新向量在
  **embed-before-tx** 写入——嵌入（慢，纯计算）在事务外逐文档批量完成，向量行与 chunks
  行**同事务**提交（短事务纪律不变，一致性问题不靠超时兜底）。
- **reconcile 尾部回填**：任务走完文档扫描后，若端口可用且当前 epoch 存在缺向量的
  chunk（存量索引/历史失败），分批嵌入补齐——启用语义检索后首次 reconcile 一次性
  回填全库（325 文档/6255 chunk 量级为分钟级 CPU 时间，job 异步不阻塞 UI）。

**混合召回（查询语义扩展）**：

- 候选池 = 词法 FTS 命中 ∪ **向量 top-K**（K=池上限 64）：向量检索对当前 epoch 全量
  chunk_vectors（model_id 匹配）算余弦取最近——JS 侧计算（6255×512 量级为毫秒级，
  sqlite 向量扩展不做）。词面零重叠但语义相近的文档由此进入候选池。
- 向量独有命中不带 bm25 分：先与词法命中按 chunkId 去重合并，再走既有「语义余弦重排」
  （对所有池成员可用，自然交错排序）；融合/聚合/事实字段全部不变。
- 诊断 additive：`semanticRecalled`（向量独有进入池的数量）。失败/缺数据各层独立降级：
  模块缺/模型缺/下载失败/嵌入抛错 → 该层不可用，词法照常（既有语义）。

**装配与开关**：`knowledgeSemanticEnabled` 缺省 false（仅 desktop 本地 host 暴露开关，
V1 纪律同 §5d.10/§5b.8）；开启后装配注入 **lazy 端口**——首次 embed 时才加载
onnxruntime/下载模型（createLocalServices 同步约束不受影响）。VaultSearch 工具与
UI 同链受益。

**验收映射**：K-VEC-1 迁移 v5 与级联清理；K-VEC-2 变更文档向量同事务写入（stub 端口）；
K-VEC-3 回填阶段补齐存量；K-VEC-4 词面零重叠文档经向量召回进入候选（stub 端口）；
K-VEC-5 各层降级独立且诊断如实。

**准确性保障（2026-10-13 增补，用户要求「必须保证准确性」）**：

- **超长 chunk 的窗口化嵌入**：bge 512 token 窗口下，1200 字符 chunk 的尾部内容语义
  不可见（中文 ≈ 1 token/字，截断损失近半）。本地端口对超窗文本按 510 token 切多窗
  分别推理，CLS 向量**取均值后再归一**——整段语义保留；查询天然单窗，两侧口径一致。
  索引耗时随窗口数线性上升（可接受）。
- **向量覆盖可观测**：洞察快照 additive `vectorCoverage`（chunksWithVectors/
  totalChunks/modelId）——语义是否真的覆盖全库，用户看得见，不靠猜。
- **嵌入输入构造（2026-10-13）**：嵌入输入 = 标题 + 标题路径 + **净化正文**
  （`search/embeddingInput.ts` 纯函数：markdown 链接取文字、wikilink 别名优先、
  裸 URL 整体移除、HTML/强调/代码标记剥离、连续空白折叠——URL 与语法标记是
  嵌入 token 汤，会把向量拉向语法噪声）。索引侧 embed-before-tx、检索侧重排
  补嵌共用同一组合函数（口径分叉会让余弦失去意义）。
- **余弦下限门控（2026-10-13）**：向量独有召回仅收录余弦 ≥
  `SEMANTIC_RECALL_FLOOR`（0.3，初值待棘轮校准后只许上调）——无答案问句的
  「最近邻」也会有一定相似度，不设门控会让不相关文档混入候选；词法命中不受此限。
- **重排复用已存向量（2026-10-13）**：语义重排优先复用 chunk_vectors 的已存
  向量（与索引侧同源），仅对池内缺向量成员（回填未完成等）按组合输入补嵌——
  消除「召回用存储向量、重排用现嵌正文」的两次嵌入不一致；缺向量成员不参与
  余弦重排、保持原名次殿后（诚实降级）。
- **准确性棘轮（A28 前置）**：手工核对中文标注集
  （`packages/services/test/fixtures/semanticAccuracyDataset.ts`，语义意图问句 +
  已知目标笔记 + 无答案负例，零/低词面重叠设计）+ 阈值门禁（Recall@30 ≥ 0.9 /
  Hit@1 ≥ 0.6 / MRR ≥ 0.7，初值待真机首跑校准后**只许上调**）。模型在位时真跑
  本地端口全链；模型缺失时显式 skip（NOT_RUN 诚实语义），绝不静默编造数字。

## 5c. VaultView 四视图 UI（W04，2026-10-10 落地）

本节是工作单 W04 的行为契约。实现位于 `packages/ui/src/v4/vault/knowledge/`（自研新模块，
不触碰任何还原/上游对齐目录）与 `packages/ui/src/v4/VaultView.tsx`（既有面板的整合点）。
渲染进程消费的 accessor 接入：`packages/services/src/accessor.ts` 增加可选
`knowledgeIndexService`/`knowledgeQueryService`；`packages/client/src/remoteServiceAccess.ts`
经 RPC channel 建代理（与 `obsidianVaultService` 同形，远端/bots host 未注册该频道时为
调用期失败，由 UI 错误态呈现，不在构造期抛错）。

### 5c.1 信息架构与导航

- 四视图 = VaultView 内顶部切换：`笔记 / 智能问库 / 洞察 / 审核`，默认「笔记」；
  不新增 Knowledge 顶级导航（PRD §2.1，ADR #2 不重建编辑器）。
- 「笔记」是既有 VaultView 能力的原样保留：文件树、Markdown 编辑器（CodeMirror）、
  wiki link、图片粘贴、选区引用/右侧问答、滚动记忆、草稿冲突恢复。本阶段唯一增量是
  「引用回跳」：智能问库的证据跳转携带 quote selector 的行号区间，打开笔记后按行锚定
  并选中原引用区间（`vault-quote-reveal.ts`，行号口径免疫 CRLF 差异——quote selector 的
  行号在原始与规范化文本中同义，字符偏移则随换行符漂移，不用偏移锚定）。
- 「智能问库」接真实 Query/Index/Citation RPC（§5b/§5）；「洞察」已由 §5g 落地为
  真实数据四区（2026-10-12，替代本节早先的占位语义）；「审核」在 W06 写路径翻转前
  只呈现真实授权状态与"未开放"说明，不伪装功能。

### 5c.2 状态所有者（补 §1 表）

| 状态                                         | 所有者                                  | 说明                                                                                                  |
| -------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 四视图激活 tab                               | VaultView 组件内 React state            | 会话内易失；不持久化、不进全局 store（无跨面板订阅需求）                                              |
| 智能问库 run 事实（候选/status/diagnostics） | 服务端 Query 服务（§5b.6）              | UI 只保留「当前 runId + runGeneration + seq」投影，`onRunUpdated` 迟到事件按 runId+代数丢弃（A22）    |
| 候选列表展示序                               | 本地 rank（服务端 bm25+融合）           | Jev（W05）未来只覆盖排序提示，不改候选事实、不抢已选文章焦点（PRD 检索原则 2/3）                      |
| Evidence Inspector 态                        | UI 组件内状态（按 articleId 键）        | 数据源只有 `prepareEvidence`/`resolveCitation` 结构化结果；UI 不本地复验 sha、不缓存跨 run 的可信判定 |
| 索引状态条                                   | `IKnowledgeIndexService.getStatus` 快照 | UI 只显示不缓存权威事实；每次 run 落定与手动刷新时重取                                                |
| 提交幂等键                                   | UI 生成 `clientRequestId`（randomUUID） | 重试同一次提交复用同键（§5b.1 幂等契约）                                                              |

### 5c.3 智能问库交互契约

> **B7 时序注记（2026-11-11）**：引用回跳的 reveal 派发带 pending-reveal 语义——
> 原子延迟到「编辑器容器可见 + CodeMirror 初次度量完成」后派发（选中/滚动/聚焦同一
> dispatch），settle 窗口内校验重放；起因与机制详见剥离 spec §4.1 B7 收口注记
> （v3.17.2 合并丢失 vault-live-markdown.css import 导致滚动容器缺失的修复同记）。

- **意图**：`自动识别（默认）/ 找文章 / 仅检索 / 问内容 / 比较` 五选一；auto 为 UI
  启发式分类（比较/对比/区别 → compare；找/哪篇/那篇/文章/标题/记得 → find；
  问/为什么/如何/是什么/总结 → answer；默认 find——FIND 是默认形态，候选优先，
  ADR #3）。意图只决定呈现形态与空态提示，**不改变 RPC 请求参数**（`createRun`
  无 intent 字段，§5b.1；UI 不得伪造第二套契约）。
- **仅检索（lookup，N1 Smart Lookup，剥离 spec §8/B5）**：检索即终点——直接走同一条
  createRun→search 混合召回（不新建检索路径），全程不出现任何发起 QA 的入口：
  轮级「向 Agent 提问/比较」handoff 区与候选卡「加入 Agent/就此追问」动作一并隐藏，
  仅保留候选、核验与「跳到原文」定位跳转；断网/语义不可用时检索照常（本地索引），
  状态条按既有 banner 显式降级（semanticUnavailable 等）。lookup 只能显式手选，
  auto 启发式不产出（检索即终点是用户对本次查询的声明，不是猜测）；单选语义与
  find 一致。
- **输入**：多行自然语言；Enter 提交、Shift+Enter 换行、IME composition 期间 Enter 不提交。
- **run 生命周期**：提交 = `createRun`（携带 sessionId 与 clientRequestId）→ `search`；
  检索中可取消（`cancelRun`，结果按 runGeneration 丢弃）；取消不清空上一轮可用结果（PRD §8
  `searching_local` 禁止行为）。新提交使旧 run 投影立即失效（runId 替换 + 旧事件不匹配即丢）。
- **候选**：按文章聚合（服务端已去重），默认露出前 5 篇、可「展开全部」；每篇显示标题、
  相对路径、命中章节（matchedHeading）、有界原文节选（excerpt）、命中 chunk 数与
  「为何候选」（章节 + 命中数；**不展示百分比分数冒充准确率**，score 只进默认折叠的
  Decision trace）。多候选并列展示，不自动选一篇（A09）；用户点击才有选中态。
- **摘录命中高亮（2026-10-12 补）**：候选 excerpt 内按本轮查询词元（§5b.5
  `extractQueryTerms`，shared 单一出处）做 `<mark>` 高亮——大小写不敏感子串匹配、
  命中区间不重叠（§5b.5 `planTextHitIntervals`）。纯展示层行为：excerpt 事实字段、
  「加入 Agent」携带的引用文本与证据 Inspector 的 Receipt 摘录一律原样，不经高亮
  逻辑改写；查询无可检索词元（如纯标点）时不渲染高亮。
- **证据 Inspector**：候选卡「核验」→ `prepareEvidence`（签发 receipt，§5.1）→ 立即
  `resolveCitation` 复验（§5.2）→ `current` 显示有界 excerpt + 行号区间 + 「跳到原文」；
  `stale/missing/forbidden/no_source/source_stale` 各自显式呈现机器原因。跳到原文只在
  current 后可用：切到笔记视图打开 `relativePath` 并按 quote 行号区间锚定选中。
- **完成态引用冷启动回跳**：Electron 重启后即使用户尚未打开 Vault，Agent 回答里的可信
  引用仍须一次点击完成回跳。Workspace shell 只可延后该次事件并惰性挂载隐藏的 VaultView；
  路径解析、Receipt 复验、二次读文件与最终切换到笔记视图仍由挂载后的 VaultView 单一路径
  完成。挂载失败、15 秒超时、Session/Workspace/Vault 作用域变化或复验非 `current` 均
  fail-closed，且不得因预挂载而显示 Vault 或打开缓存路径。
- **完成态来源面板呈现契约（KnowledgeAnswerSources，2026-10-18 补记；终审发现
  ui-know-a-6）**：完成态 Agent 回答下方的来源面板遵循 **display-only** 原则——模型的
  `[n]` 标记只是展示编号，不授予任何权限、不构成「该命题语义为真」的核实声明
  （面板固定呈现免责文案）。具体契约：
  1. 每个来源条目显示 `[n] 文件名`；`n` 只与同一产品轮内 CLI 已准入 UserInputRow 的
     引用清单绑定（`knowledgeTurnCitations` 投影），不与模型文字自洽；
  2. 「回答提及」标注：仅当本轮回答正文经 `auditKnowledgeAnswerCitationCoverage`
     审计确实引用了该编号（knownNumbers），条目追加「回答提及」标记；未被引用的
     来源照常列出但不标注——标注是「正文用了」的客观事实，不是「已核实」；
  3. 审计提示（如实呈现缺口）：正文存在无来源归属的 prose 段落时按计数提示
     「N/M 段落无来源标注」；正文出现清单外的未知编号（如 `[9]`）时以警示样式
     列出，只有实际携带 Receipt 的来源可点击；
  4. **按 receiptId 回跳**：点击条目只传 opaque receiptId 经
     `requestKnowledgeCitationOpen`（当前 session/workspace 作用域、单飞去重、
     失败 toast 结构化原因），由 VaultView 重新 `resolveCitation` 后按实际原文
     路径与行号打开——与 §5e.10「回跳」同一可信链路，普通引用与模型生成的
     `[1]` 文本不获得该权限。
- **追问**：沿用同一 Vault 源发起新 run（上一轮候选折叠保留在「上一轮」区）；
  「把引用加入当前 Agent」是**可信证据语义**（PR #23 起，取代早期「userselect 普通引用」
  表述）：点击时经 `verifyPreviousKnowledgeCandidateEvidence` 重新核验并签发新 Receipt，
  引用携带 `evidenceReceiptId` 进入发送链，CLI admission 与队列提升照 §5.3 复验；wire 侧
  conversationQuotes 的对应条目同样携带 `evidenceReceiptId`（完成态读取端据此区分可信
  引用与普通选区，混合输入不丢引用）；无会话时该入口禁用并提示。
- **扩搜**：检索扩搜上限一次由服务端承担（OR 降级，§5b.5）；UI 只通过
  `diagnostics.matchRelaxedToOr` 如实呈现「已自动扩大检索一次」，不提供第二轮人工扩搜入口。
- **Decision trace** 默认折叠：diagnostics（lexicalChunkHits/lexicalCandidates/
  matchRelaxedToOr/semantic+原因）、score、quote selector、runId/sourceEpoch 全部在折叠区。
- **模型不可用/无会话**：问内容/比较意图仍执行同一本地检索；答案生成入口 = 把证据引用送入
  既有 Agent 会话（复用 selection 机制，不新建会话，ADR #7）。无模型/断网/无会话时检索与
  浏览完全可用，该入口禁用并提示（A18）。

### 5c.4 UI 状态映射（工作单 9 态 → 真实数据源）

| UI 态                | 数据源                                                                | 呈现                                                                                       |
| -------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 无 Vault             | `getStatus.configured=false` 或 run `no_source`                       | 连接引导卡（指向笔记视图左下角 Vault 切换器），不自动扫描（A01）                           |
| 索引 partial         | `coverage.partial` + 各排除计数                                       | 状态条显示已索引数与排除原因计数（A04 的 UI 面）                                           |
| 索引未建             | configured 且 `coverage.indexedFiles=0` 且无进行中 job                | 提供「建立索引」按钮 → `startReconcile`；进行中显示 job 状态                               |
| semantic unavailable | `getStatus.semantic` / `diagnostics.semantic`                         | 显式「语义检索不可用（本地词法检索正常）」+ 原因，不冒充语义结果                           |
| Jev 拒绝/超时        | W05 前 Jev 默认关闭（ADR #5）                                         | 排序增强区显示「未启用，当前为本地排序」；拒绝/超时分支的交互归 W05，本阶段不存在 Jev 请求 |
| 无答案               | run `empty`                                                           | 「未找到可核验来源」+ 改写建议；不编造标题/链接（A10）                                     |
| 多候选               | 候选 >1                                                               | 并列展示不强选；用户点击才有选中态（A09）                                                  |
| 过期/撤权            | run `source_stale`、`prepareEvidence` 同名结果、resolve `forbidden/*` | 显式提示源已失效；旧候选禁止签发新 receipt（服务端已拒绝，UI 如实透传）                    |
| 模型不可用           | 无 sessionId / selection 注入失败                                     | 检索可用，答案入口禁用并说明（A18）                                                        |
| Host 重连/RPC 失败   | service 调用 reject（含断连代理错误码）                               | 错误态 + 重试按钮；重试复用同一 clientRequestId 幂等语义                                   |

**冷启动索引引导（2026-10-12 补）**：vault 已配置但 `coverage.indexedFiles=0`（或索引
job 进行中）时，智能问库给常驻引导，不再限于空查询态——冷启动时一次检索必然拿到空
结果，引导若只在 idle/failed 出现，用户检索后反而失去入口。实现为结果区引导块，与
状态条（`indexMissing`/`indexing` 两码语义不变，派生自同一模型纯函数）互补：

- 无进行中 job：说明文案 + 「建立索引」按钮 → `startReconcile`；服务端
  `alreadyRunning=true` 幂等返回既有任务（§5b.8），UI 以 busy 态 + 建立中态替换按钮
  双层防重复触发；
- job 进行中：同一位置显示进行中状态（spinner + 已索引文件计数，来自 job 视图真实
  字段），不渲染第二个触发入口；状态随既有轮询刷新，job 离场后回到按钮或消失。
- 未配置 vault 的既有语义（noVault 引导卡，A01）不变：`configured=false` 时不出现本块。

### 5c.5 渲染与跨平台纪律

- 全部排版走 `text-ui-*` 令牌（DESIGN.md 强制约束），颜色只用语义 token；浅/深色、
  Windows/macOS/Linux、窄屏（390px）布局用 flex/min-w-0/min-h-0 适配，不引入固定宽度。
- 键盘可达：输入区可 Tab 到达；候选卡为 button（Enter 触发）；折叠区/展开按钮 focus 可见。

### 5c.6 验收映射

A01（无 Vault 引导）、A06/A08/A09/A10 的 UI 部分（候选优先、多候选并列、负例不编造）、
A18 的 UI 部分（无模型可浏览）、A20（旧编辑器回归）、A22（取消/切库旧结果不覆盖）。
A21（主题/平台/窄屏）：静态令牌纪律已由 W07 回归锁定——
`packages/ui/test/knowledgeUiDiscipline.test.ts` 对 knowledge UI 源文件禁任意字号
（`text-[..px]`/行内 `fontSize`/根字号突变）与裸色值，并锁 i18n 两语言齐全与对等；
跨平台真实渲染与 GUI 截图仍未实测（本环境无显示服务器，缺口见 W07 交付报告）。
证据见 `docs/vaultview/delivery/W04_DELIVERY.md`、`docs/vaultview/delivery/W07_DELIVERY.md`、
`packages/ui/test/knowledgeAskModel.test.ts`、`packages/services/test/knowledgeAskUiFlow.test.ts`。

证据规则：每项记录真实 command / environment / exit code；`NOT_RUN` 必须写原因。

| ID         | 场景                                                                                                                                                              | 期望                                                                      | 状态                                                                                                                                                                                                                                                                                                             |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| K-POL-1    | 纯形状策略：`.obsidian/**`、`.hidden/**`、点文件、非 .md、空段、`..`、空串                                                                                        | 全部拒绝自动放行                                                          | 已实现（`test/permission-path-policy.test.mjs`）                                                                                                                                                                                                                                                                 |
| K-POL-2    | Unicode/中文文件名、`.MD` 大小写                                                                                                                                  | 原样保留并放行（平台大小写语义内）                                        | 已实现（同上）                                                                                                                                                                                                                                                                                                   |
| K-POL-3    | 防逃逸：根外绝对路径、UNC 路径、`\\?\` 扩展路径、`..` 穿越、根内软链文件/目录逃逸、已存在目录冒充 `.md`                                                           | 一律静默（交回问询）                                                      | 已实现（同上）                                                                                                                                                                                                                                                                                                   |
| K-POL-4    | 相对路径带根内 cwd / 无 cwd / 根外 cwd                                                                                                                            | 放行 / 静默 / 静默                                                        | 已实现（同上）                                                                                                                                                                                                                                                                                                   |
| K-POL-5    | 缺失/坏配置：env 未设、目录缺失、JSON 损坏、根被删、根是文件、`allowAgentWrites=false`                                                                            | 全部静默，不产生 allow 决策                                               | 已实现（既有 + 新增用例）                                                                                                                                                                                                                                                                                        |
| K-POL-7    | 分隔符等价：`notes\sub\b.md` 在任何平台按 `/` 分隔解析（先归一再解析，与面板 `normalizeRelativeMarkdownPath` 一致）                                               | 解析为 `notes/sub/b.md`，绝不作为字面文件名放行；POSIX 上不绕过隐藏段检查 | 已实现（CI ubuntu/macos 实证修复，`test/permission-path-policy.test.mjs`）                                                                                                                                                                                                                                       |
| K-HOOK-1   | hook stdin/stdout E2E：根内 `.md` Write/Edit + allow → allow 决策，无持久化规则                                                                                   | 结构化 allow，其余静默 exit 0                                             | 已实现（`test/hooks-e2e.mjs`）                                                                                                                                                                                                                                                                                   |
| K-HOOK-2   | E2E：`.obsidian/**`、`.hidden/**`、非 Markdown、软链、root 外、`allowAgentWrites=false`                                                                           | 均不得自动 allow（静默）                                                  | 已实现（A29）                                                                                                                                                                                                                                                                                                    |
| K-HOOK-3   | 合法 Markdown 编辑与既有默认问询不回归                                                                                                                            | 根内 .md 仍 allow；其余行为不变                                           | 已实现（A30）                                                                                                                                                                                                                                                                                                    |
| K-DOC-1    | matcher `Write                                                                                                                                                    | Edit` 真实边界写入 spec；代码/UI 不宣称能拦 Bash/MCP L2/L3 写入           | 文档与代码一致                                                                                                                                                                                                                                                                                                   | 已实现（本 spec §2 + `specs/obsidian-plugin.md`） |
| K-IDX-1..n | 索引/召回/中文检索/多 Host lease（A02–A05、A07）                                                                                                                  | 见 `04_ACCEPTANCE/ACCEPTANCE_MATRIX.md`                                   | W02 已实现（§5b.7，证据 `docs/vaultview/delivery/W02_DELIVERY.md`）；A07 质量门槛归 W05                                                                                                                                                                                                                          |
| K-EV-1..n  | Receipt/stale/伪造 citation/admission 复验（A12–A19）                                                                                                             | 同上                                                                      | W03 已实现（§5.5，证据 `docs/vaultview/delivery/W03_DELIVERY.md`）                                                                                                                                                                                                                                               |
| K-UI-1..n  | VaultView 四视图（A01、A20–A22）                                                                                                                                  | 同上                                                                      | W04 已实现（§5c，证据 `docs/vaultview/delivery/W04_DELIVERY.md`）                                                                                                                                                                                                                                                |
| K-JEV-1..n | Jev 默认关闭/降级（A23–A28）                                                                                                                                      | 同上                                                                      | W05 已实现决策层与评测框架（§5d）；A24 真实联调与 A28 真实标注集对比保持未实测（缺凭据/标注集）                                                                                                                                                                                                                  |
| K-W06-1..n | Proposal 账本/幂等/conflict（A31–A34）                                                                                                                            | 同上                                                                      | 机制已实现（§5e，证据 `docs/vaultview/delivery/W06_DELIVERY.md`）；A31 的 P0 通道硬阻断未实现 → 门禁未满足，正式裁定 `WRITE_SAFETY_NO_GO.md`，写路径默认关闭（§5e 引言/§5e.8）                                                                                                                                   |
| K-W07-1..n | 发布前集成与回归（A16 服务面全链、A21 静态面、A23/A35 零出站、A36 仓库门禁、A37 协议面、双 Host 索引竞争/切源迟到丢弃/撤权/索引 partial/伪造 receipt/提示词注入） | 每项真实 command/exit code                                                | W07 已执行（证据 `docs/vaultview/delivery/W07_DELIVERY.md`：`knowledgeE2EFullChain.test.ts` 全链 3 用例、`knowledgeUiDiscipline.test.ts` 4 用例、knowledge 全量 110 用例、手机远控 51、远端 20、CLI wiring 15、obsidian-plugin 套件；A24/A28 真实联调与真实标注集、真实 Electron/真机 GUI E2E 未执行并写明原因） |

## 5d. Jev 多阶段决策与离线评测（W05，2026-10-10 落地）

本节是工作单 W05 的行为契约。实现位于 `packages/services/src/knowledge/decision/` 与
`packages/services/src/knowledge/eval/`（自研新模块，不触碰任何还原/上游对齐目录）。
ADR #5/#11 继续有效：**Jev 默认关闭；未经授权不把笔记内容送任何出站模型**。

### 5d.1 模块构成与默认关闭

| 单元                  | 文件                                                     | 职责                                                                                                                                                                  |
| --------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DecisionProvider 端口 | `decision/decisionProvider.ts`                           | `KnowledgeDecisionProvider.decide(request)`：对**已召回的候选片段**做命题级相关性判断；实现自带出站授权责任（与 Embedding 端口同形）                                  |
| LocalFallback         | `decision/localFallback.ts`                              | 确定性本地产出：全部候选 `status:"fallback"`、保持本地名次；任何远端失败/关闭都落到这里，本地候选永远可用                                                             |
| JevAdapter            | `decision/jevAdapter.ts`                                 | DecisionProvider 的 Jev 实现：逐候选一次 TypeSafe `systemOne` Noul 调用（经注入 transport），校验分数/ID，失败单候选回退                                              |
| HTTP transport        | `decision/jevTransport.ts`                               | `JevTransport.post(request)` 端口 + 默认 `fetch` 实现（POST `{baseURL}/v1/systemone`，`Authorization: Bearer`）；API Key 只从 Host 侧安全配置注入，不进 renderer/日志 |
| DecisionPolicy        | `decision/decisionPolicy.ts`                             | 本地确定性策略：五动作裁决、扩搜一次、单调融合（纯函数，可脱离 IO 单测）                                                                                              |
| Consent 账本          | `decision/decisionConsent.ts`                            | Host 内存授权账本：授予/撤销/逐调用重查                                                                                                                               |
| 决策缓存              | `decision/decisionCache.ts`                              | 进程内有界缓存（键含 provider/model/policy/vault/epoch/queryHash/chunkSha），换源/撤权/版本变化即失效                                                                 |
| Telemetry             | `decision/decisionTelemetry.ts`                          | 出站计数/延迟样本/token 用量计数器；不落任何查询与片段文本                                                                                                            |
| 决策管线              | `decision/decisionPipeline.ts`                           | 编排：授权门 → 缓存 → provider → 校验 → 融合 → 迟到丢弃；产出 run 的 `decision` 诊断                                                                                  |
| 离线评测              | `eval/evaluationMetrics.ts`、`eval/evaluationHarness.ts` | 纯指标函数 + 走真实检索代码路径的 A/B harness                                                                                                                         |

**默认关闭的实现含义**：`createKnowledgeServices` 不注入 `decisionProvider`（与
`embeddingPort` 同形可选）→ 管线恒走 `off` 分支，`outboundCount=0`，`grantDecisionConsent`
返回 `granted:false, reason:"disabled"`。renderer 无法注入 provider（端口只在 Host 侧工厂
注入），凭证不进 RPC 面。远端 Embedding 与回答模型的授权是各自独立的端口/会话通道，
决策授权不复用、不隐含（ADR #11）。

### 5d.2 状态所有者（补 §1 表）

| 状态                        | 所有者                                       | 说明                                                                                                                                                                         |
| --------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 授权账本（consent receipt） | Query 服务进程内存（`decisionConsent.ts`）   | 按 consentId 索引；绑定 provider/vaultId/sourceEpoch/queryHash/candidateHashes/TTL；不持久化，进程重启即丢（重新询问用户）                                                   |
| 决策缓存                    | Query 服务进程内存（`decisionCache.ts`）     | 键 = sha256(providerId\|model\|policyVersion\|vaultId\|sourceEpoch\|queryHash\|chunkSha)；仅本机、不持久化请求全文；epoch 变化/撤权/policy 或 model 版本变化即失效；LRU 有界 |
| 出站计数与延迟样本          | `decisionTelemetry.ts`（服务生命周期内累计） | `outboundCount` 是 A23 的断言面；日志不写查询/片段/凭据                                                                                                                      |
| run 的 decision 诊断        | run 视图字段（§5b.6 run 所有权的延伸）       | `KnowledgeRunView.decision`，见 §5d.6                                                                                                                                        |

### 5d.3 TypeSafe 契约（2026-10-10 真实文档验证，非 Python 示例猜测）

适配目标以当日抓取的官方文档为准（记录于 W05 交付报告 §3）：
HTTP API（docs.typesafe.ai/api.md）：`POST {baseURL}/v1/systemone`，头
`Authorization: Bearer <KEY>` + `Content-Type: application/json`，请求体
`{ state, model, questions: { <name>: { type: "noul", instructions, criteria?{true,false} } } }`，
响应 `{ model, answers: { <name>: { type: "noul", noul: 0..1 } }, usage: { input_tokens, output_tokens } }`；
错误语义 401/422/429（退避）/529（过载）。JS SDK（docs.typesafe.ai/sdk/javascript.md）：
npm `@typesafe-ai/sdk`，`new TypeSafeClient({ apiKey, baseURL, timeout, maxRetries, fetch })`，
`client.systemOne({ state, questions, model? }, options?)` → `answers.<name>.noul` + model/usage，
`noul(instructions?, criteria?)` 辅助构造问题。

- 适配器面向**注入的 transport 端口**编码，默认实现按上述 HTTP 契约；未引入 npm 依赖
  `@typesafe-ai/sdk`（避免为本仓库默认关闭的可选能力增加硬依赖；SDK 形状与 HTTP 形状已
  双向核对一致，切换 SDK 只是替换 transport 实现）。
- 凭证仅存在于 Host 侧安全配置（构造 transport 时注入）；RPC 面、日志、诊断、缓存键
  一律不含 Key 与绝对路径。

### 5d.4 P0 合并决策（不为每条 Query 固定连跑 9 次）

- P0 每**候选**恰好一次出站调用：单条 Noul 问题同时承载「相关性 + 直接证据」判定
  （instructions 要求命题级匹配而非话题相似；criteria.true = 直接陈述/具体回答查询所指向
  的观点，criteria.false = 仅主题相关或泛泛而谈）。
- 意图歧义、充分性、引用支持**不在 P0 触发远端决策**：意图由 UI 既有启发式承担（§5c.3，
  不改 RPC）；充分性由本地 policy 阈值裁决（§5d.5）；引用支持由 Receipt 复验链承担
  （§5，服务端事实，模型评分不可替代）。仅当离线评测证明 P0 单问题不足时，后续工作单
  才按「真正需要」增量引入远端子决策。
- 出站候选上限默认 20（候选池 30 内截断），并发默认 4，单调用超时默认 3s，阶段预算
  默认 6s（JEV_DETAIL §0C.4 实验初值，全部可经 policy 配置覆盖）。

### 5d.5 本地 DecisionPolicy（纯函数）

动作词表：`SHOW_CANDIDATES / EXPAND_ONCE / ASK_CLARIFICATION / PREPARE_EVIDENCE_FOR_AGENT /
NO_RELIABLE_MATCH`。裁决顺序（硬条件优先，Jev 不可越权）：

1. 首轮检索无命中且未扩搜过且 tokenizer 判定 `canRelax`（存在 ≥3 字 CJK run 或部件
   ≥2，§5b.5；2026-10-12 前旧判据为「词元 ≥2」，单段长中文查询因此永不降级）→
   `EXPAND_ONCE`，编排器以同一 query/scope/
   硬过滤做 §5b.5 降级形态重试**一次**（A11 上限；`matchRelaxedToOr` 如实入诊断）——先于空候选
   终态判定，否则不可达；
2. 无候选（两轮检索后仍空）→ `NO_RELIABLE_MATCH`——Jev 不能补召回（D32-01）。
3. 有候选且有合法 Jev 分数：top noul ≥ `directThreshold`（实验默认 0.75）→
   `PREPARE_EVIDENCE_FOR_AGENT`（**仅建议**：表示该候选可直接走 prepareEvidence 送
   Agent；不自动签发 receipt，实际签发永远经 §5.1 复验）。
4. 有候选且 top noul < `abstainThreshold`（实验默认 0.45）但存在非零中段分数，或前两名
   分差 ≤ `ambiguityBand`（实验默认 0.08）→ `ASK_CLARIFICATION`（呈现"不确定，可能是
   这几篇"，不强选一篇，A09/A27）。
5. 其余 → `SHOW_CANDIDATES`。无 Jev 分数（off/denied/fallback）时在 1/2/5 中裁决。

融合：`finalScore = 0.35 × normalizedLocal + 0.65 × noul`（JEV_DETAIL §0C.3 实验起始权重，
policyVersion 钉住）；`normalizedLocal` = 名次归一 `(n - rank + 1) / n`（bm25 跨查询量纲
不可比，名次单调鲁棒）。单候选回退时 `finalScore = 0.35 × normalizedLocal`（仅本地项，
相对名次保持）；**绝不把 noul 数值展示为正确率**（§5c.3 score 折叠纪律延伸）。

### 5d.6 授权绑定与 run 诊断

- `grantDecisionConsent({ runId, candidateIds? })`：run 落定且有候选时授予
  `{ granted:true, consentId, expiresAtMs }`，绑定授予时刻的 provider/vaultId/sourceEpoch/
  queryHash(=sha256(规范化 query))/candidateHashes（候选 chunkSha256 集合，可被子集授权）/
  TTL（默认 60s，单 query）。追问/新 Query 是新 run，必须重新授权（§0C.5 追问行）。
- `revokeDecisionConsent({ consentId })`：撤销并清除该授权关联的缓存条目；撤销后进行中的
  阶段在**下一次逐调用重查**时失败回退。
- **实际调用前重查**：JevAdapter 在每个候选的出站调用前重验完整绑定（provider/vault/
  epoch/queryHash/该候选 chunkSha/未过期/未撤销），任一不匹配 → 该候选本地回退，不再出站。
  阶段结束后管线重验 sourceEpoch，已变 → 整个决策丢弃（按 source_stale 语义，§5b.6）。
- `KnowledgeRunView.decision`（nullable，RPC additive）：
  `{ status: "off"|"denied"|"applied"|"fallback"|"cancelled", reason, action, providerId,
modelVersion, policyVersion, outboundCount, scoredCount, fallbackCount, cacheHitCount,
latencyMs }`。`reason` 机器可读（`disabled_no_provider / consent_missing / consent_expired /
consent_revoked / timeout / http_429 / http_5xx / invalid_score / unknown_candidate /
provider_error / cancelled`），不含查询文本、路径与凭据。

### 5d.7 降级与竞态

- 单候选失败（超时/429 短退避一次后仍失败/5xx/529/取消/非法评分（非有限数或出 [0,1]）/
  未知候选 ID/授权失效）→ 该候选 `fallback`，**其余候选照常**；整阶段失败（budget 耗尽、
  provider 抛错、授权整体失效）→ 全部回退 LocalFallback。本地候选与排序永远完整可用
  （A25）。
- 迟到响应：决策结果落定时校验 `runGeneration`（cancelRun/新提交即失效，A22/A26 语义
  延伸）与 sourceEpoch；不匹配即整包丢弃，绝不覆盖新 Query 的候选。跨 run 结构隔离：
  决策阶段按 runId 作用域，不存在 A 覆盖 B 的路径（J07）。
- 缓存失效：键含 policyVersion/model/sourceEpoch/vaultId/queryHash/chunkSha（J09）；撤权
  清除关联条目；命中不产生出站（`cacheHitCount` 计入诊断，`outboundCount` 不增）。

### 5d.8 离线评测框架（A07/A28 的工具面）

- `evaluationHarness` 走**真实**检索代码路径（`searchKnowledgeLexical` + 决策管线）对比
  变体：`lexical`（无语义端口）/ `hybrid`（+Embedding 端口）/ `hybrid+jev`（+DecisionProvider）/
  `hybrid+reranker`（同端口注入另一 provider 实现）。
- 指标（`evaluationMetrics.ts` 纯函数，逐个可单测）：Recall@30、Hit@1/Hit@5、MRR、
  No-answer FP（无答案样本被宣布命中的比例）、Evidence Precision（top-1 候选是否含相关
  chunk）、P50/P95 延迟、成本代理（outboundCalls / inputTokens / outputTokens / cacheHits）。
- 数据集要求（EVAL_DATASET_SPEC）：真实脱敏、人工标注的中文查询；标注分歧复核仲裁；
  Jev 自身评分不得作为真值。**本阶段仓库内只有合成脱敏试点样例（测试 fixture，非人工
  标注集）**——指标数字只证明框架计算正确，不构成任何真实收益声明（A28 保持未实测）。

### 5d.9 验收映射

证据规则同 §6：真实 command / environment / exit code；`NOT_RUN` 必须写原因。
证据见 `docs/vaultview/delivery/W05_DELIVERY.md` 与
`packages/services/test/knowledgeDecisionPolicy.test.ts`、`knowledgeJevAdapter.test.ts`、
`knowledgeDecisionPipeline.test.ts`、`knowledgeEvaluationHarness.test.ts`。

| ID            | 场景                                                                 | 状态                                                                                       |
| ------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| A23 / K-JEV-1 | 默认关闭/拒绝 → `outboundCount=0`、grant 返回 disabled               | 已实现（pipeline 测试）                                                                    |
| A24 / K-JEV-2 | 真实非私密 Noul 请求 + SDK/model/耗时记录                            | **未实测（缺凭据）**：transport 线格式经本地假服务器逐字段断言；真实出站待用户提供 API Key |
| A25 / K-JEV-3 | 429/5xx/timeout/NaN/未知候选 ID → 本地候选保留 + 降级标记            | 已实现（adapter/pipeline 测试）                                                            |
| A26 / K-JEV-4 | 迟到/取消决策不覆盖新 Query；重排不改候选事实（articleId 稳定）      | 已实现（pipeline 测试；UI 选中锚点由 W04 reducer 按 articleId 保持）                       |
| A27 / K-JEV-5 | 无答案负样本不被强选（NO_RELIABLE_MATCH / ASK_CLARIFICATION 硬条件） | 已实现（policy 测试）                                                                      |
| A28 / K-JEV-6 | 真实人工标注中文集 A/B                                               | **未实测（缺标注集）**：框架 + 合成脱敏试点集已交付                                        |
| A11           | 扩搜上限一次由 policy 执行                                           | 已实现（policy 测试 + 既有 OR 降级回归）                                                   |
| A35           | 决策出站独立授权、日志无全文/凭据                                    | 已实现（consent/telemetry 测试）                                                           |

### 5d.10 配置来源与 Host 装配（2026-10-11 补：打通「模型设置」最后一公里）

W05 交付了完整的决策层实现，但 `createLocalServices` 调 `createKnowledgeServices()` 时从未注入
`decisionProviderFactory`——功能在生产链路恒为关闭，且没有任何设置面能配置凭据。本节定义配置的
唯一来源、装配的唯一路径与生效语义，作为实现依据。

**配置项与所有者（单一出处）：**

| 配置                        | 所有者                                         | 键/字段                                                                                      | 默认值                                        |
| --------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Jev 开关                    | `AppSettings`（app 级，非 workspace 级）       | `knowledgeJevEnabled`                                                                        | `false`（ADR #5：缺省关闭）                   |
| 决策模型提供商              | `AppSettings`                                  | `knowledgeJevProvider`（`typesafe`/`openrouter`/`ai-gateway`）                               | `typesafe`                                    |
| TypeSafe 端点覆盖           | `AppSettings`                                  | `knowledgeJevBaseUrl`                                                                        | 缺省 = 官方托管端点 `https://api.typesafe.ai` |
| TypeSafe API Key            | `credentialService`（加密 `credentials.json`） | `KNOWLEDGE_JEV_CREDENTIAL_KEY`（shared 契约常量，生产方与消费方引用同一常量）                | 无                                            |
| OpenRouter Jev 模型标识     | `AppSettings`                                  | `knowledgeJevOpenrouterModel`（该提供商必填）                                                | 无（空 = 该提供商禁用）                       |
| OpenRouter Jev 端点 baseURL | `AppSettings`                                  | `knowledgeJevOpenrouterBaseUrl`（该提供商必填，由 OpenRouter 文档提供）                      | 无（空 = 该提供商禁用）                       |
| OpenRouter API Key          | `credentialService`                            | `KNOWLEDGE_JEV_OPENROUTER_CREDENTIAL_KEY`                                                    | 无                                            |
| AI Gateway Jev 模型标识     | `AppSettings`                                  | `knowledgeJevAiGatewayModel`（该提供商必填）                                                 | 无（空 = 该提供商禁用）                       |
| AI Gateway 部署 baseURL     | `AppSettings`                                  | `knowledgeJevAiGatewayBaseUrl`（该提供商必填，形如 `{网关部署}/v1/systemone`，由部署方提供） | 无（空 = 该提供商禁用）                       |
| AI Gateway API Key          | `credentialService`                            | `KNOWLEDGE_JEV_AI_GATEWAY_CREDENTIAL_KEY`                                                    | 无                                            |

**决策模型提供商（2026-10-11 补，同日二修）**：评分模型与 agent 聊天模型相互独立，不进
provider registry。**systemOne 是 Jev 全生态唯一的线协议**（Jev 没有 OpenAI 兼容端点）——
官方托管之外，第三方 AI Gateway（TrueFoundry / Kong / Vercel AI Gateway / LiteLLM /
Pydantic AI 等）与 OpenRouter 的 Jev 决策端点都按原样代理同一协议形状（Kong 文档：请求
路由至 `{网关route}/v1/systemone`；OpenRouter 以 Decisions API 形态列出 Jev）。提供商之间
只有**端点部署、凭据与模型别名**的差异，不存在协议翻译层；`JevTransport` 端口即 systemOne
线协议本身（`createSystemOneHttpTransport`，`POST {baseURL}/v1/systemone` + Bearer），adapter
（授权/超时/重试/校验）与提供商无关：

- `typesafe`：官方托管端点 `POST {base|https://api.typesafe.ai}/v1/systemone`（§5d.3 已验证
  契约），baseURL 可覆盖（网关/代理场景），是唯一有内置缺省端点的提供商。
- `openrouter`：`POST {baseURL}/v1/systemone`，baseURL **必填**、由 OpenRouter 文档/控制台
  提供——本仓不硬编码未证实公开规范 URL 的端点；模型标识为提供商侧 Jev 别名（如
  `typesafe/jev-latest`）。
- `ai-gateway`：`POST {baseURL}/v1/systemone`，baseURL **必填**、由网关部署方提供（各部署
  各自的 Jev 路由，无跨部署统一默认值）；模型标识为部署侧 Jev 别名。

fail-closed：远程提供商的 model/baseURL/Key 缺一即禁用（装配返回 null，grant 走 disabled，
零出站）；typesafe 仅 Key 必填、baseURL 空白回落官方端点。各提供商凭据键独立、不混用。

**决策记录（2026-10-11）**：初版曾把 openrouter / ai-gateway 适配为 chat/completions 形状
（JSON 裁决翻译层），并给 ai-gateway 硬编码了 `ai-gateway.vercel.sh/v1` 缺省端点。经证据
复核（Kong/TrueFoundry/Pydantic 网关文档均按 `{route}/v1/systemone` 原样代理；Jev 无
OpenAI 兼容端点）与用户裁定，该翻译层整体拆除，统一走 systemOne 传输；无法证实公开规范
URL 的提供商一律 baseURL 必填（fail-closed），不做隐藏默认。

**装配路径（唯一写入方是 `createLocalServices`）：**

```text
设置 UI（开关/baseURL → settingService.update；Key → credentialService.save 经既有 RPC）
        │
desktop host 异步初始化段（initializeServices）：
  knowledgeJevAssembly = await resolveKnowledgeJevAssembly({ settingService })
        │   开关关 或 Key 缺失 → null（fail-closed，功能关闭）
        ▼
createLocalServices({ knowledgeJevAssembly })
        │  非空才传 decisionProviderFactory（快照闭包 → systemOne transport + JevAdapter）
        ▼
createKnowledgeServices(...)（注入即代表 flag+凭据已校验，延续 §5d.1 语义）
```

- **同步约束**：`createLocalServices` 是同步函数，而凭据/设置读取是异步——预解析必须发生在
  host 已有的异步初始化段，经新 option 传入；禁止在装配函数内部引入半异步状态。
- **内置端点（2026-10-13；同日二修 openrouter）**：typesafe → `https://api.typesafe.ai`
  （官方文档实证）+ 路径 `/v1/systemone`；openrouter → `https://openrouter.ai/api/alpha`
  - 路径 `/decisions`（OpenRouter「alpha/decisions」决策端点，出现在 Jev/TypeSafe 模型
    页——openrouter **不代理** /v1/systemone 形状，首版误用标准 /api/v1 已修正）；
    ai-gateway → `https://ai-gateway.vercel.sh/v1` + 路径 `/v1/systemone`（初值依据：
    最知名 AI Gateway 产品；自有网关部署——Kong/TrueFoundry 等按部署路由 Jev——经设置
    覆盖）。`baseURL` 留空 = 内置缺省；用户覆盖 baseURL 时路径仍按提供商固定。
- **配置热生效（2026-10-13）**：Jev 配置（开关/提供商/Key/端点/模型）变更**即时生效，
  免重启**。机制与时序：
  ```
  设置 UI 写配置 → indexService.refreshDecisionConfig()（确定性即时路径）
                        ↘ 置空装配签名
  下一决策 stage：providerSource() 解析当前装配（settings+credentials）
        → 签名变更 → 清决策缓存（键不含端点/凭据）→ 以新装配重建 provider
        → 授权链（grant）经同一 providerSource 绑定当前 provider
  兜底：未触发 refresh 时，签名比较基于「上次解析时刻」，TTL 语义由每次 stage
  解析天然覆盖（每次 stage 都重读配置，无陈旧窗口）。
  ```
  边界：consent 账本不受 provider 重建影响（providerId 常量）；动态源缺席
  （server/stdio/远程）时回退静态注入或功能关闭，行为与本节早先版本一致。
- **测试连接（2026-10-13 配置 UX）**：设置页「测试连接」按钮 →
  `IKnowledgeIndexService.testJevConnection()`——用当前装配真实发一次最小
  systemOne 探测（10s 超时）：2xx+合法答案=ok（含延迟）；401/403=Key 无效；
  其余非 2xx/异常原文携带。装配缺失（开关未开/必填项缺失）→ ok=false +
  配置未完成提示。Jev 决策与语义检索的**全部配置项变更即时生效，无需重启**
  （语义端口经 KnowledgeSemanticContext.setPort 热切换，§5b.9）。
- **语义端口热切换（2026-10-13）**：`KnowledgeSemanticContext` 改可变持有
  （get port / setPort）——协调器/编排器/检索器持有同一上下文引用，setPort 后
  全链即刻可见；`knowledgeSemanticSource`（host 侧按开关解析 lazy 本地端口）
  经 refresh RPC 触发切换。语义检索开关从「重启生效」升级为「即时生效」；
  模型文件缺失时下载/回填路径不变。
- **范围裁定（V1）**：仅 desktop local host 预取装配。server/stdio/core 三条 `createLocalServices`
  调用链不预取 → Jev 恒关闭；远程 workspace 的 knowledge 频道本就不在
  `legacyRemoteWorkspaceRpcContract` 内，手机链路自然不可达，不触碰 `web-remote-replayable` 语义。
- **策略参数**：阈值/预算/权重维持 policy 实验初值（§5d.5），首版不进设置 UI。
- **安全不变式（延续 ADR #5/#11、A35）**：API Key 只存 credentialService；设置表单经既有
  credentialService RPC 写入、不回显明文、不进日志；renderer 不持有 Key 事实；grant 流程不变。

**验收场景（本轮新增）：**

| ID       | 场景                    | 断言                                                                                                                                                                 |
| -------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| K-JEV-7  | 开关关（或缺省）→ 装配  | `resolveKnowledgeJevAssembly` 返回 null；knowledge 服务 decision.provider 为 null；grant 返回 disabled（A23 语义不变）                                               |
| K-JEV-8  | 开关开、Key 缺失 → 装配 | 同上 fail-closed：返回 null，不出站、grant disabled                                                                                                                  |
| K-JEV-9  | 开关开、Key 存在 → 装配 | 返回 `{ baseUrl, apiKey }` 快照；decisionProviderFactory 注入后 grant 正常签发；baseURL 覆盖生效（空串/空白回落官方默认）                                            |
| K-JEV-10 | 设置面写入              | 开关/baseURL 走 `settingService.update`，Key 走 `credentialService.save/delete`；AppSettings 校验 schema 接受新字段                                                  |
| K-JEV-11 | 提供商分发              | openrouter/ai-gateway 缺 model/Key 任一 → null（禁用）；齐备 → 对应快照且只读各自独立凭据键；三提供商线格式（规范端点/署名头/覆盖）与解析宽松度经假 fetch 逐字段断言 |

## 5e. 审核写入与安全写回（W06，2026-10-10 落地；评审修复轮 1 收敛为 NO-GO 交付）

### 2026-10-17 收尾复评增量（优先于本节历史基线）

- 写前以及每个文件变更前必须重新加载提案，拒绝已拒绝、revision 或 changesHash 已改变的提案，并重新检查批准 TTL；排队闭包中的旧对象不能授予写权限。
- Apply/Undo/reconcile 共享同一 Vault 的跨进程运行所有权。SQLite 短事务声明 owner PID + 随机 token，活跃或无法判定已死亡的 PID 不能被接管；不使用时间超时夺权。进程死亡后才可只读 reconcile，绝不自动重放文件。索引库新增 v6 运行所有权表，不改现有账本数据；旧版本回退前停止所有 Host，新表可保留。
- 文件创建使用独占创建语义；不得由“先检查不存在再 rename”覆盖等待期间新建的文件。普通外部编辑器不参与 Drora 账本锁，文件 SHA 属乐观冲突检测，不宣称操作系统级 compare-and-swap。
- 本轮交付候选的 L2 能力仅授予 `desktop-local` Host；remote/unspecified authority 仍拒绝激活。它是维护者委托助手复评后的版本装配决定，不是从 authority 推导出安全签字。L1 与 L2 两个用户开关仍默认关闭，用户显式启用后才能执行已批准提案；本轮不合并或部署。

本节是工作单 W06 的行为契约。实现位于 `packages/services/src/knowledge/review/`（自研新模块，
不触碰任何还原/上游对齐目录）；channel 字面量 `ServiceChannels.KnowledgeReview =
"knowledge-review"` 在 `packages/shared/src/channels.ts`（单一出处）。

**门禁裁定（诚实口径，完整引用 W00 条件）**：W06 的门禁是 TASK_GRAPH `tasks[6].gate =
"S03 Hard Write Safety GO"`。W00 对 S03 的判定是**有条件 GO**（`W00_EVIDENCE_REPORT.md` §7），
其 GO 前提为：

1. **先修三洞**（全部位于 runtime 层，须程序化门控、不依赖插件 hook）：
   (1) plan 模式两处打洞——无 `destructiveHint` 的 MCP 直通（`core/src/permission/service.ts:415-422`）
   - memory md 覆盖 plan deny（`core/src/tool/executor/memory-file-permission.ts:38-46`）；
     (2) node_repl/MCP 无内容规则粒度，一次「总是允许」即持久化整工具 allow
     （`core/src/tool/executor/permission-suggestions.ts:24-36` + `permission/service.ts:292`）；
     (3) Bash 整工具 allow 规则短路含重定向在内的一切命令
     （`core/src/tool/handlers/bash-command-rule-evaluator.ts:14`）；
2. **P0 分级门控**：任意路径写（Bash/js/未声明 destructive 的 MCP）强制逐次确认 + 禁整工具
   持久 allow；统一挂点 `resolveToolCallCapabilityFlags`（`permission-capability.ts:28-39`）；
3. **有意分歧集合仅限**：MCP server 进程内写盘、宿主自动写盘、yolo 直通（改审计+receipt）。

截至 W06 交付，`c39ce371..HEAD` 对上述三洞文件零改动、P0 门控未实现——**门禁未满足**。
按工作单「没有强硬阻断的真实证据，只提交 `WRITE_SAFETY_NO_GO.md`」执行：

- 本节机制（Proposal/批准/账本/Undo/reconcile）已落地并测试，但**执行/撤销写路径默认
  fail-closed**：`createKnowledgeReviewService` 的 `writePathEnabled` 缺省 false，
  `applyProposal`/`undoOperation` 返回结构化 `write_path_disabled`，文件零触碰；
  生产装配（`node.ts` 经 `knowledgeServices`）不传使能，仅测试显式开启；
- 提案/批准/账本/只读 reconcile 面保持可用，供审计与门禁复验；
- 正式交付裁定见 `docs/vaultview/delivery/WRITE_SAFETY_NO_GO.md`（含 GO 路径）。
  门禁通过前，不得在代码、UI 或文档中宣称审核写入已生效。

### 5e.1 模块构成

| 单元             | 文件                      | 职责                                                                                                                                                             |
| ---------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DTO 与状态机词表 | `review/reviewTypes.ts`   | Proposal/批准/Operation 视图、变更类型、结构化拒绝原因（RPC 面唯一定义处）                                                                                       |
| 账本存取         | `review/reviewStore.ts`   | `review_proposals / review_approvals / review_operations / review_operation_files` 行映射、operationId 唯一约束、prepared→applying 单赢家转移（BEGIN IMMEDIATE） |
| 审核服务         | `review/reviewService.ts` | `IKnowledgeReviewService` 接口 + descriptor + 实现：Proposal 生命周期、批准绑定、经 Vault 门面的 CAS 写执行、Undo、reconcile；每 vault 进程内异步互斥            |

### 5e.2 状态所有者（补 §1 表）

| 状态                                                   | 所有者                                                                                                                    | 说明                                                                                                                                                                                 |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Proposal（目标源/来源证据/base SHA/revision/精确内容） | knowledge-index.sqlite v3 `review_proposals`（vaultId + revision + changesHash + changes JSON）                           | 与索引同库但**不在任何清除路径上**：`requestRebuild`/reconcile/`pruneStaleSourceRows` 只清 documents/chunks/chunks_fts/index_jobs/coverage，绝不触及 review 四表与 evidence_receipts |
| 批准账本                                               | 同库 `review_approvals`，主键 (proposal_id, revision)；绑定 changesHash + sourceEpoch + expiresAtMs                       | 过期/换 revision/换 epoch 的批准自然失效，不删行（审计历史）                                                                                                                         |
| Operation ledger                                       | 同库 `review_operations`（operationId PRIMARY KEY，唯一约束）+ `review_operation_files`（每文件 base/next/snapshot/状态） | 快照（写前内容）在落盘前先入账本；崩溃后凭账本 reconcile                                                                                                                             |
| 进程内写互斥                                           | 服务实例内存 per-vault 异步互斥                                                                                           | 只防同进程交错；跨 Host 串行靠账本转移 + 门面 CAS（§5e.6）                                                                                                                           |
| `undoing` 跨 Host 撤销领用（2026-10-17 增量回写）      | 同库 `review_operation_files.status=undoing`（durable 单赢家 claim：CAS 领用 + settle）                                   | 同一 operation 的 undo 只有一个领用者；领用后崩溃由只读 reconcile 依盘面证据落定（绝不自动重放）                                                                                     |
| vault 级并发写栅栏（2026-10-17 增量回写）              | `reviewStore` 转移检查：同 vault 存在 applying/undoing 行时新的 apply/undo 被 `reconcile_required`/`operation_busy` 拒绝  | 防同 vault 双写交错；非参与写者（绕过账本的进程外写）不可见——文档如实记录的 limitation                                                                                               |
| 审核视图选中态等 UI 局部状态                           | 归后续 UI 工作单（W04「审核」视图当前只呈现真实状态）                                                                     | UI 不缓存权威事实                                                                                                                                                                    |

### 5e.3 RPC 面（`IKnowledgeReviewService`）

`createProposal / reviseProposal / getProposal / listProposals / approveProposal /
rejectProposal / applyProposal / reconcileOperation / reconcileStuckOperations /
undoOperation / getProposalChangeContent / listRecentOperations`。

（2026-10-17 增量回写：`listRecentOperations` 为本轮新增的只读操作历史 RPC（vault 作用域、
至多 100 条），供审核视图 undo 目标与操作状态展示；配套的 Vault 写授权 RPC
`setAgentWritesEnabled`（含 epoch 失效）在 `IObsidianVaultService` 面而非本面。）

- `createProposal({ title, reason, evidence, changes })`：每条 change = `{ kind:
"write"|"create"|"delete", relativePath, baseSha256?(write 必填/create 必为 null/
delete 必填), content?(write/create) }`。创建即绑定当前 vaultId 并逐条校验：
  路径经 `normalizeRelativeMarkdownPath`（仅非隐藏 `.md`）+ `getSafeVaultTarget`
  （逐段 lstat 拒软链）；write 的 baseSha256 必须等于当前文件实际 sha256（创建时即对
  齐现实，杜绝「批准一个基于幻觉旧版」的提案）；content ≤2MB（与门面上限一致）。
- `reviseProposal`：任何 changes/标题/理由/证据变化 → `revision+1` + changesHash 重算；
  旧 revision 的批准仍在账本但**只对旧 revision 有效**——apply 只认当前 revision 的批准
  （A32「Diff 改后旧 revision 无效」）。
- `approveProposal({ proposalId, ttlMs? })`：记录 `(proposalId, revision, changesHash,
sourceEpoch, approvedAtMs, expiresAtMs)`（TTL 默认 10 分钟，钳位 [0, 24h]——显式 0/negative 为测试钩子（立即过期），生产 UI
  不传；非法 TTL 在账本持久化前整批拒绝且不改动既有批准。2026-10-17 勘误：原
  「[30s, 24h]」与实现不符，实现无 30s 下限）。
- `applyProposal({ proposalId, operationId? })`：全量前置校验（§5e.5）通过才执行；
  operationId 是调用方幂等键——已存在则**原样返回账本记录，绝不二次执行**（A33）。
  **S03 总门（评审修复轮 1）**：`writePathEnabled` 缺省 false 时 apply/undo 直接返回
  结构化 `write_path_disabled`（先于一切其他校验），文件零触碰（§5e 引言）。
- `reconcileOperation / reconcileStuckOperations`：对 `applying`/`uncertain` 的账本行做
  **只读文件证据核验 + 账本状态落定**，绝不执行任何文件写（A33「未知结果 reconcile 后
  才继续」；重启恢复入口）。
- `undoOperation({ operationId })`：对该 operation 内已 applied 的文件按逆序做带当前
  SHA 验证的逆操作（§5e.7）。
- `getProposalChangeContent({ proposalId, relativePath })`：读取提案内某文件的精确目标
  内容（Diff 预览用；≤2MB）。正文原文继续走既有只读通道，本方法只回提案内声明的内容。

### 5e.4 Proposal 契约（L2）

- **目标源**：创建时解析当前源（`resolveKnowledgeSource`，vault-config.json 唯一事实源），
  绑定 vaultId；未配置/根失效 → 结构化 `no_source` 拒绝。
- **来源证据**：`evidence` 数组（receiptId 引用或文字说明）原样入账本，供审批人核对
  「为什么改」；服务不校验 receiptId 的 current 性（证据是审批上下文，不是写授权）。
- **目标 base SHA**：每条 write/delete change 携带 baseSha256；create 携带 null。
- **proposalRevision**：从 1 起单调递增；changes 内容集的任何变化都产生新 revision。
- **精确 Diff**：changes JSON 保存目标精确内容（nextContent），Diff 由 (baseSha 内容,
  nextContent) 完全决定；**不存模糊指令**（「把这些文件整理一下」不是合法提案）。
- **L3 不可表达**：路径规则（仅普通非隐藏 `.md`）+ 内容 ≤2MB + 无批量通配/目录操作 →
  批量重构、修改 `.obsidian`、非 Markdown 写在类型面上无法构造（ADR #8 的 L3
  「默认不自动执行」在本门面是结构性排除，不是开关）。

### 5e.5 批准绑定与 apply 前置校验（未批准/过期批准绝不写文件）

apply 在**任何文件 IO 之前**按序校验，任一失败返回结构化拒绝（机器可读 reason），
不产生半写状态：

1. 提案存在且未 rejected；当前 vaultId 与提案一致；`allowAgentWrites=true`（撤权即拒）；
2. 当前 revision 存在批准行：revision 匹配、changesHash 与当前 changes 重算一致、
   sourceEpoch 与当前 epoch 一致（切库/撤权重授即失效）、未过期；
3. operationId 幂等检查：账本已存在 → 返回既有记录（不执行）；`applying` 状态的既存
   operation → 拒绝并指向 reconcile；
4. 单赢家转移：`INSERT operation(prepared)` → `UPDATE ... SET status='applying'
WHERE operation_id=? AND status='prepared'`（BEGIN IMMEDIATE；影响行数=0 即另一
   Host 在执行 → `busy` 拒绝，绝不并发进文件写）。

### 5e.6 Operation ledger 与双 Host 串行

- operationId 唯一约束（PRIMARY KEY）；状态机 `prepared → applying → applied /
conflict / uncertain`；per-file 状态 `prepared / applying / applied / conflict /
not_landed / undoing / undo_applied / undo_conflict`（`undoing` 为 2026-10-17 增量
  回写：跨 Host durable 单赢家撤销领用，领用后崩溃经只读 reconcile 落定）。
- **先保护快照**：每个文件写前，把当前内容（≤2MB）+ sha256 写入
  `review_operation_files`（snapshot 列），再执行门面写入；快照落账本失败即中止该
  operation（无快照不写，Undo 无依据）。
- **冲突即停**：任一文件 conflict（base sha 失配 / 门面 CAS conflict / 删除时 sha 不符）
  → 立即停止后续文件，operation 置 `conflict`；已 applied 的文件保持独立可 Undo。
- **双 Host 串行**：同 operationId 由唯一约束 + prepared→applying 单赢家转移串行；
  不同 operationId 写同一文件由门面 read-SHA + atomic rename CAS 串行（后写者
  conflict）；同进程并发由 per-vault 互斥排队。三层合起来保证：同一文件的两次审核写
  绝不交错落盘，第二个操作者拿到结构化 conflict 而非静默覆盖。
- **结果未知（断线/崩溃）**：process 死亡让账本停在 `applying`；恢复后只能经
  reconcile 落定：文件 sha==next → `applied`；sha 与 base、next 均不同 → `conflict`
  （外部编辑介入）；sha==base → `not_landed`（operation 回 `prepared`，**重放必须
  显式再次调用 apply**，服务任何路径都绝不自动重放）。诚实的已知限制：sha==base 无法
  区分「从未写入」与「写入后被外部还原为逐字节相同内容」——因此 not_landed 只表述
  「当前文件处于 base 版本」这一事实，不含对执行史的断言。

### 5e.7 Undo（带当前 SHA 验证的逆操作）

- write 的逆 = 用快照覆盖（门面 CAS `expectedSha256 = applied 时记录的 nextSha`）；
  create 的逆 = 删除（CAS 同上）；delete 的逆 = `createOnly` 重建快照内容。
- 执行前验证当前文件 sha 与账本记录一致；不一致（外部编辑/旁路写入）→ `undo_conflict`，
  文件原样保留，绝不覆盖。Undo 同样要求 allowAgentWrites=true 且 vault 匹配；不需要
  新批准（它恢复的是已批准操作之前的状态），但全程留账本痕迹（undo 状态 + 时间）。
- Undo 不可用（快照缺失/已 undo）→ 结构化拒绝；部分文件的 undo 失败不影响其他文件
  继续（逐文件独立，operation 视图如实呈现每文件结果）。

### 5e.8 覆盖边界与门禁前提（A31 的诚实结论）

- **本门面硬覆盖（门禁通过后生效）**：经 `IKnowledgeReviewService` 的 L2 写——未批准/过期/
  换 revision/换 epoch/撤权/冲突一律结构化拒绝，文件零触碰（A32/A33/A34 的测试面）；
  当前因总门关闭（§5e 引言）暂不可达。
- **未满足的 GO 前提（不是有意分歧，必须修）**：P0 任意路径写通道——Bash、node_repl(js)、
  未声明 destructive 的 MCP——按 W00 GO 前提必须在 runtime permission 层程序化实现
  「强制逐次确认 + 禁整工具持久 allow」（三洞清单见 §5e 引言）。这些通道当前可绕过
  PermissionRequest hook（W00 矩阵 §3–§4 实证），在前提落地前构成 NO-GO 的直接理由。
  **2026-10-11 进展**：三洞修复与 P0/P1/P2 分级门控已在 runtime permission 层程序化落地
  （`specs/agent-write-safety.md`，28/28 专项测试，逐路径证据
  `docs/vaultview/delivery/S03_WRITE_SAFETY_RUNTIME_COVERAGE.md`）；**写路径仍默认关闭**，
  本门与总门状态不变，待 S03 复评通过后按 NO-GO §3.4 以独立改动翻转。
- **有意分歧集合（仅限以下三项，按 W00 收窄口径）**：MCP server 进程内写盘、宿主自动写盘
  （artifacts/exec 日志/memory md/workflow 草稿等 8 类）、yolo 直通——这些无法逐路径硬阻断，
  按 W00 改为「模型可见工具全覆盖 + 自动写盘审计日志 + yolo 需显式 receipt」并在本 spec 记录
  （审计事件面属后续工作单，当前以账本快照 + SHA 证据检测作为本门面范围内的补偿控制：
  旁路写入必然改变文件 SHA → 后续 apply/undo/提案 base 校验结构化 conflict，绝不静默覆盖）。
- **线性化限制（必须随实现声明）**：门面的 read-SHA + atomic rename 不是严格线性化
  CAS——SHA 校验与 rename 之间存在窗口，外部 Obsidian（或任何进程）在该窗口内保存
  会被本次写入覆盖（外部编辑丢失，本方写入成功）。本服务不做跨进程文件锁（Windows/
  macOS/Linux 无可移植的强制锁语义），只承诺：a) 窗口最小化（校验后立即 rename）；
  b) 账本快照 + SHA 证据让丢失可被发现（后续操作 conflict）；c) 本服务自身的并发写
  （双 Host/双 operation）经账本转移串行。对外部并发编辑不承诺零丢失——这是
  read-SHA 乐观锁的结构极限，不是可修的实现缺陷。

### 5e.9 验收映射

证据规则同 §6：真实 command / environment / exit code；`NOT_RUN` 必须写原因。
证据见 `docs/vaultview/delivery/W06_DELIVERY.md`、`docs/vaultview/delivery/WRITE_SAFETY_NO_GO.md`
与 `packages/services/test/knowledgeReview.test.ts`。

| ID  | 场景                                                                                    | 状态                                                                                                                                      |
| --- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| A31 | Write/Edit（W01 hook 收窄）/Bash/MCP/js/宿主自动写的真实覆盖报告                        | **有条件**：报告=本节 §5e.8 + `W00_TOOL_WRITE_MATRIX.md`；P0 通道（Bash/js/MCP）硬阻断未实现 → 门禁未满足，正式裁定 WRITE_SAFETY_NO_GO.md |
| A32 | 未批准/过期批准/审批后改稿（revision+1）绝不写文件                                      | 已实现（review 服务测试；机制层面，写路径当前默认关闭）                                                                                   |
| A33 | 重复 operationId 只执行一次；断线未知结果 reconcile 后才继续；重启 reconcile 不自动重放 | 已实现（review 服务测试）                                                                                                                 |
| A34 | 外部并发修改 conflict 不静默覆盖；Undo 验证当前 SHA；双 Host 同文件串行；旁路写盘可检测 | 已实现（review 服务测试）                                                                                                                 |

- 测试只用合成临时 Vault（`mkdtemp`），绝不修改用户真实 Vault；软链不可用平台（Windows 非
  开发者模式）跳过对应用例并以 junction 补目录逃逸覆盖。
- 日志不写笔记全文、凭据、绝对路径；hook 静默路径不产生任何输出。
- Jev 与一切外发默认关闭（ADR #5/#11）。

### 5e.10 Evidence 生产者与 Composer 可信接线（W09，2026-10-11 落地；整合至 PR #23，取代 W09 独立附件实现）

（原独立 §5f「Evidence 生产者、审核消费与 L2 开关」整体并入 §5e 作 5e.10–5e.14，2026-10-17 消除与 §5f agent VaultSearch 的编号冲突；既有「§5f.1–§5f.5」引用一律按本节序号对应。）

- **唯一状态所有者**：`packages/ui/src/lib/conversationSelectionReference.ts` 的会话／工作区作用域引用列表；不另建 `knowledgeEvidenceAttachment` scope 或平行的附件组件。
- **引用快照持久化与懒水合（D-4 修复条款，2026-10-18 补记；终审发现 ui-lib-a-2）**：
  引用快照与草稿文本同为用户未提交输入，必须同生命周期——引用随每次 scope 写入
  **write-through** 到 localStorage（per-workspace 键空间 `drora-v4-selection-references:v1:`
  前缀、session 与 `__draft__` 作用域分桶，与 composerDraftStore 同模式），renderer 重载后
  首次读取 **miss 时懒水合**恢复；此前引用只存模块级内存 Map 而草稿文本跨刷新持久化，
  重载后文本恢复、引用清零，manifest 校验判 mismatch、发送被永久禁用且无恢复入口。
  坏存储/形状不符整批丢弃回落无引用态（warn 审计一次，不抛错）。**安全性依据
  （服务端复验兜底）**：水合的引用与内存引用同信任级——receipt 在点击
  （resolveCitation）与发送（CLI admission/queue promotion）时都会被服务端按
  session/workspace/turn 重新复验（§5.3），过期收据得到结构化 SEND_FAILED（可重新
  准备），伪造 localStorage 无任何收益。
- **原文与凭据**：`KnowledgeAskView → prepareEvidence → resolveCitation → knowledgeAgentHandoff` 逐来源验证；`MarkdownSelectionReference` 同时持有模型可见的 excerpt/path 和 renderer-only 的 opaque `evidenceReceiptId`。`evidenceSource` 记录已验证的 index/path/heading/lines，供发送前一致性校验，绝不序列化进 `userselect`。
- **发送链**：Composer 冻结引用快照、`collectConversationEvidenceRefs` 只从带 Receipt 的 Markdown 引用提取 `[{receiptId}]`，经 `ConversationComposer → SessionPane → CLI` 协议提交；CLI admission 和 queue promotion 再次独立复验。普通选区不获得可信语义。
- **Agent handoff**：ANSWER 可选 1–5 篇，COMPARE 至少 2 篇、最多 5 篇；任一来源准备或解析失败则整批失败，不部分进入 Composer。修改来源数量、顺序、路径、章节、行号会令 `conversationKnowledgeSources.validateKnowledgeSourceManifest` 拒绝发送。只修改自然语言提问可继续发送。
- **交接 prompt 的 locale 固定契约（模型面豁免记录，2026-10-18 补记；终审发现
  ui-lib-a-4）**：来源清单表头（`KNOWLEDGE_SOURCE_MANIFEST_HEADER` =
  `来源索引（顺序与附带的原文证据片段一致）：`，单一出处
  `packages/ui/src/lib/conversationKnowledgeSources.ts`）与交接指令行为
  （`knowledgeAgentHandoff.ts` 的「请仅依据附带的 Obsidian 可信证据回答…」「每个有
  事实依据的结论请引用来源编号 [1]、[2] 等…」等固定中文措辞）属 **locale 固定契约**：
  表头被 `validateKnowledgeSourceManifest` 在发送前逐行回解析（清单一致性预检），
  指令措辞与来源编号语义互为配套，本地化任何一侧都会破坏模型面往返解析或令同一
  会话内中英清单混杂。因此模型面文案**不做本地化**，豁免于 i18n 双语纪律——该纪律
  仅约束人类可见 UI 面（§5c.5/A21）；用户可见的提问正文与 UI 文案照常双语。
- **回跳**：已附加可信引用在 Composer 可请求核验后打开原文；事件只传 receiptId/session/workspace，VaultView 重新 `resolveCitation` 后校验路径与 quote。普通引用和模型生成的 `[1]` 文本不获得这一权限。
- **迁移原则**：旧 PR #15 的 `knowledgeEvidenceAttachment.ts`、`useKnowledgeEvidenceAttachments.ts` 和 `KnowledgeEvidenceChip.tsx` 属于已被统一可信引用链路替代的历史实现，不要重新加入并行状态系统。W09 的 L2 审核功能和开关则保留并迁移至本 PR。对于任何没有服务端 Receipt 的材料，严格标示为普通引用。
- **集成点记录（F-1 残余补记 2026-10-17）**：`packages/ui/src/components/ai-elements/message.tsx`（vercel/ai-elements 派生，非还原 bundle 文件）持有可信引用渲染接线：import `lib/knowledgeCitationMarkdown`、nonce `useMemo`、scoped markdown 缓存键、`knowledgeCitationRemarkPlugin` 注入与 link renderer 的 `resolveBoundKnowledgeCitation` 分支——上游同步 ai-elements 时须重放上述接缝；自研主体在 `lib/knowledgeCitationMarkdown.ts`。

### 5e.11 审核视图消费 review 服务

- `KnowledgeReviewView` 改为消费真实 `IKnowledgeReviewService`（accessor `knowledgeReviewService`，
  本地 ServiceCollection 与远端代理均已注册）：提案列表（按创建倒序）、逐提案
  revision/changesHash/文件清单与目标内容预览（`getProposalChangeContent`，delete 显示删除态）、
  动作批准/拒绝（待审）、应用（已批准，`operationId=randomUUID` 幂等键）、undo（applied，
  以持久账本派生目标）、reconcile（applying/uncertain/undoing——2026-10-17 起审核视图
  提供 reconcile 人工动作入口，S03 NO-GO 期间亦可用，它是卡点态在产品内的唯一解除
  路径）。全部动作的错误以服务端结构化拒绝码呈现，不本地伪造状态；批准/重新批准前
  必须逐文件成功预览当前 revision 的精确内容（未看全/预览读失败 fail-closed 禁用批准，
  过期重批同样受此门约束），预览缓存按 (proposalId, revision, path) 作用域。
- 空态：未配置 Vault → 引导；无提案 → 说明提案从何而来（人工作业提案创建入口已实现，见 §5e.14/G67；
  早期「无提案生产者入口」表述已过时）；服务不可用 → 真实错误态。

### 5e.12 L2 写路径开关（writePathEnabled）：S03 NO-GO 运行时硬门

- **S03 裁定**：历史 NO-GO 裁定见 `WRITE_SAFETY_NO_GO.md`；2026-10-17 起按维护者委托的收尾复评（`S03_CLOSEOUT_2026-10-17.md` 与 §5e「收尾复评增量」）对 `desktop-local` Host 定向放行装配门；remote/unspecified 仍拒绝。L1/L2 两个用户开关仍默认关闭，用户显式启用后才可执行已批准提案（双重条件不变）。
- **两个相互独立的必要条件**：只有装配门（`writeSafetyGatePassed === true`；2026-10-17 起 `node.ts` 经 `isReleasedReviewWriteAuthority` 对 `desktop-local` 放行，其余 authority 仍 false）且用户偏好启用（`reviewWritePathEnabled === true` 或经授权的显式测试参数），引擎的 `writePathEnabled` 才可能为 true；**仅在配置文件中手工写 true、重启桌面端、或点击审核页开关，均不能单独获得写权限**。
- **持久化**：`vault-config.json` 的 `reviewWritePathEnabled?: boolean` 仅记录用户偏好；`setVaultReviewWritePathEnabled` 是唯一写入口，读-改-原子写；重新配置 Vault 清除此字段。偏好并非安全门禁，配置读取出错时禁写。
- **状态竞争**：初始化配置异步加载期间如发生用户切换，旧读取结果必须失效；并发开关写入串行且按调用顺序执行。关闭指令到达时运行时授权立即撤销（即使落盘未完成），失败不得重新开放。配置不存在时失败并保持禁写。
- **UI**：审核页读取 `isWritePathActivationAllowed()`；门禁未满足时开关禁用并明确展示 S03 NO-GO 提示。提案浏览、批准/拒绝以及只读 reconcile 仍可用；apply/undo 均由服务端给出 `write_path_disabled` 结构化拒绝。
- **解锁条件**：须由另一个经审计、通过自动化与桌面验收的 S03 工作单，在生产 host **显式**传入安全批准（不能从用户可编辑的 Vault 配置推导），届时再允许 L2 偏好产生写能力。仅测试夹具传 true 可用于验证后续写入状态机。

### 5e.13 如实边界

- **人工作业提案创建入口已实现（G67）**：审核页支持 `create/write/delete` 三种 Markdown 变更；
  write/delete 经真实 Vault 门面读取当前 SHA，服务端 `createProposal` 再校验文件路径、版本与精确
  内容，只有审核账本发生变化；创建和批准都不得直接写 Vault。S03 NO-GO 下 apply/undo 按钮
  禁用，服务端仍一律 `write_path_disabled`。本入口不冒充已实现 Jev 自动知识治理提案 Agent。
  G67 在独立真实 Electron 合成 Vault 中创建、预览、批准并核实文件内容完全未变。
- 可信引用由 Composer 会话与工作区作用域持有，不将未经校验的凭据跨 Host／跨会话自动传递；普通引用仍可独立存在。
- `KnowledgeResolveCitationResult` 失败分支 status 含 `"current"` 的类型歧义维持现状（W04
  §4 建议），本阶段以 citation 存在性窄化，不在 services 侧改契约（避免破坏 W03 已锁定的
  CLI 契约面）。

### 5e.14 验收映射（整合基线）

以 `docs/vaultview/delivery/KNOWLEDGE_E2E_PHASE1_SMOKE.md` 的 G01–G55
为最终 Electron 人工验收矩阵（G56–G66 为已自动化用例；2026-10-17 勘误：原 G01–G30 口径
与全库门禁文档矛盾，少认 25 个人工用例）；`docs/vaultview/delivery/W09_DELIVERY.md` 仅保留旧 PR 的历史测试证据。
自动化入口：`packages/ui/test/knowledgeAgentHandoff.test.ts`、
`packages/ui/test/conversationKnowledgeSources.test.ts`、
`packages/ui/test/knowledgeCitationNavigation.test.ts`、
`packages/services/test/knowledgeReviewWritePath.test.ts`。

| ID         | 场景                                                                  | 验证来源                                   |
| ---------- | --------------------------------------------------------------------- | ------------------------------------------ |
| WSG-UI-1/2 | 可信引用的有界批量交接、Receipt 去重、发送前清单一致性与 CLI 二次复验 | 现行 Composer/Knowledge UI 测试 + CLI gate |
| WSG-UI-3   | L2 总门缺省关闭；配置持久化与重启后状态                               | `knowledgeReviewWritePath.test.ts`         |
| WSG-UI-4   | L2 关闭时 apply/undo 拒绝；开启仅走人工审核 CAS 路径                  | 服务端 review 测试 + GUI 验收              |
| WSG-UI-5   | 中英文审核文案和结构化状态、错误反馈                                  | UI i18n 和审核视图测试                     |

## 5f. agent VaultSearch 工具（2026-10-12 落地：agent 的只读 vault 检索入口）

此前知识流是单向的「UI 检索 → Evidence → agent 消费」，agent 自己没有检索工具（只能
grep/read 全库暴力扫）。本节给 agent 一个与 UI 同链的只读检索入口：**复用
`IKnowledgeQueryService` 同一条服务链（scope/sourceEpoch/coverage 语义全继承 §5b），
agent 是第二个消费方，不是第二条链**；不新增任何存储与状态所有者。

### 5f.1 协议面与桥接（方向 CLI→host）

```text
VaultSearch 工具（core handler，context.vaultSearchPort）
    │  contracts VaultSearchPort（端口缺席 = 工具不注册，同 includeAutomation 门式）
    ▼
bootstrap createProtocolVaultSearchPort（drora-protocol/，requestClient 反向请求）
    │  droraProtocolMethods.knowledgeSearch = "knowledge/search"（shared 单一出处）
    ▼
droraAgentService 协议分发（host 侧 if 链，同 automation/offPeak 先例）
    │  options.knowledgeQuerySource thunk（node.ts 装配处闭包引用 knowledgeServices；
    │  声明顺序晚于 agent service，thunk 只在请求期调用）→ 缺席 = 结构化不可用
    ▼
IKnowledgeQueryService.createRun + search（不携带 decisionConsentId）
```

**vault_neighbors（B5，剥离 spec §4.3）同图异枝**：core handler 经**同一**
`VaultSearchPort`（B5 定案：端口扩展 `neighbors` 方法，不设平行端口——同一注入点/
同一反向通道族/同一注册门开关来源）→ wire
`droraProtocolMethods.knowledgeNeighbors = "knowledge/neighbors"`（shared 单一出处）
→ 同一 thunk 分发 → `IKnowledgeQueryService.neighbors`（chunk_vectors v5 余弦近邻，
无 run 生命周期；收口映射在 services `query/knowledgeNeighbors.ts`）。

### 5f.2 工具契约与边界

- 名称 `VaultSearch`；**只读、无权限 gate**——「读操作不受限」是本 spec 既有语义
  （§5b.2），vault 是用户显式授权配置的事实源。
- 入参只有 `query`（必填，≤512 字符）+ `limit`（1–10，缺省 5）。§5b.1「不提供日期/
  路径范围过滤」对 agent 面同样成立：模型无法借工具扩展授权范围（ADR #3）。
- **零出站**：工具路径不携带 `decisionConsentId`，决策管线按 off/denied 处理
  （§5d.6）——Jev 全局开关与逐 run 授权面完全不被该工具触达，A23 语义原样继承。
- 结果字段白名单：`articleId/relativePath/title/matchedHeading/excerpt/quote/rank/
matchedChunkCount` + `status/reason` + `diagnostics{coveragePartial,
matchRelaxedToOr,semantic}`。**不含 score**（bm25 值不是正确率，§5d 同口径）、
  **不含 sha 字段**（可验证性归 W03 Receipt，工具摘录是「未验证引用」）与绝对路径
  （§5b.6）。`status` 直通 `KnowledgeQueryStatus`（retrieving 不会出现在落定后）。
- 摘录即证据边界：vault ≠ workspace 时 excerpt 就是 agent 可见的全部内容，读全文受
  read 工具既有 path-policy 约束（工具描述如实写明，不伪造可达性）。
- **快照新鲜度**：检索结果反映「上次完成的索引」（§5b.8 陈旧一度语义）——host 开启
  自动 reconcile 时，一次查询可能触发后台刷新，稍后重搜可见新笔记；工具描述如实
  写明，不声称实时。

**vault_neighbors（B5，剥离 spec §4.3，只读近邻检索）**：

- 名称 `vault_neighbors`（snake，先例 `submit_result`）；同 VaultSearch 门式与
  审查级别：只读、无权限 gate、`vault.read` 权限声明；注册门 = 端口在场 &&
  obsidian 宿主能力在场（剥离 spec §4.4 双条件，与 includeVaultSearch 同一开关
  同一合成、独立选项）。
- 入参只有 `notePath`（必填，vault 相对路径，≤512 字符，**精确等值匹配**当前索引
  的 documents.relative_path——不触文件系统、无 glob/前缀/日期扩权）+ `limit`
  （1–10，缺省 5）。
- **零出站、零新嵌入**：种子笔记的已存 chunk 向量（chunk_vectors v5）聚合为笔记级
  质心（N2「note 级向量聚合」同语义）对其余文档 chunk 做余弦近邻；不调嵌入端口、
  不携带 decisionConsentId。
- 结果白名单与 search 候选同界：`articleId/relativePath/title/matchedHeading/
excerpt/quote/rank/matchedChunkCount` + `status/reason`（无 diagnostics）；
  **不含相似度 score**（同「score 不是正确率」口径）、不含 sha、不含绝对路径。
- `status` 枚举：`ready/partial/empty/no_source/source_stale/note_not_found/
semantic_unavailable/failed`——`note_not_found`（路径不在当前 epoch 索引）与
  `semantic_unavailable`（语义端口关闭 `semantic_port_disabled` / 当前模型无向量
  `note_vectors_missing`）是近邻固有语义的显式降级（断网不影响本地向量；验收场景
  14 同款「显式降级」边界）；本地向量检索离线可用，不静默回退词法。
- 相似下限 `NEIGHBOR_SIMILARITY_FLOOR = 0.3`（与 SEMANTIC_RECALL_FLOOR 同 bge 余弦
  尺度的独立常量；初值待 N2/N3 真跑校准后只许上调）。

### 5f.3 验收映射

| ID   | 场景                                                                    | 状态                                                               |
| ---- | ----------------------------------------------------------------------- | ------------------------------------------------------------------ |
| VS-1 | 正常检索：候选字段白名单、quote 可回原文、diagnostics 如实              | 已实现（services 映射纯函数测试 + core handler 测试）              |
| VS-2 | 无源/空结果/失败 → 结构化 status，不编造                                | 已实现（同上）                                                     |
| VS-3 | 零出站：Jev 装配在场，工具路径 `outboundCount=0`、decision 按 off       | 已实现（不携带 consentId 语义，§5d.6 既有测试面）                  |
| VS-4 | host 无 knowledge 服务（降级/远程）→ 结构化不可用错误                   | 已实现（分发 case 单测）                                           |
| VS-5 | 端口缺席 → 工具不注册（不产生指向不存在能力的工具面）                   | 已实现（includeVaultSearch 门，同 includeAutomation）              |
| VN-1 | 正常近邻：候选白名单、排序/去自身、limit 生效                           | 已实现（B5：services knowledgeNeighbors.test + core handler 测试） |
| VN-2 | note_not_found / semantic_unavailable / no_source 结构化返回            | 已实现（同上，含换模型向量未回填形态）                             |
| VN-3 | 零出站零新嵌入：不携带 consentId、不调嵌入端口                          | 已实现（收口在 query/knowledgeNeighbors.ts，纯本地计算）           |
| VN-4 | host 无 knowledge 服务 → 同款结构化不可用（-32603/旧 host -32601 翻译） | 已实现（droraAgentService 分支 + bootstrap 端口同款降级）          |
| VN-5 | 端口缺席/宿主能力关闭 → 工具不注册（includeVaultNeighbors 门）          | 已实现（tool-contracts 注册门用例，B5）                            |

> **阶段二 P8 注记（2026-11-12）**：本表所述注册门/反向分发/端口形态已随阶段二 C7/C8
> 拆除——`VaultSearch`/`vault_neighbors` 现为插件 knowledge server 的 MCP 工具
> （`mcp__plugin_obsidian_knowledge__vault_search|vault_neighbors`，P4；检索语义/
> 候选白名单/evidence 注解零变化，`obsidian-plugin/test/knowledgeAgentTools.test.ts`
> 8 用例锁定）。可感知差异两处按裁定呈现：工具面**常驻首发**（D15，manifest
> alwaysLoad，每会话 context）与审批**逐次 ask**（D7 保守缺省，不做 authority 降档）；
> server/stdio host 不装配插件 server（P1 裁定②，差异⑨）。P8 复跑记录见
> `obsidian-plugin/docs/phase2-p8-capability-parity.md` §1/§2。

## 5g. 洞察视图（2026-10-12 落地：VaultView 四视图之三的真实数据面）

本节替代 §5c.1 中洞察视图的占位语义（「洞察建议未开放」说明随之移除）。诚实呈现原则
不变：四区卡片全部数字来自索引 DB 与进程内 telemetry 的真实聚合，**不预估、不编造、
不引入第二事实源**；实现位于 `packages/services/src/knowledge/index/insightsAggregator.ts`
（聚合纯函数）与 `packages/ui/src/v4/vault/knowledge/KnowledgeInsightsView.tsx`，均为自研
新模块，不触碰还原/上游对齐目录。

### 5g.1 RPC 面（additive）

- `IKnowledgeIndexService` 增 `getInsights(): Promise<KnowledgeInsightsSnapshot>`：host
  端聚合纯查询——只读当前 `(vaultId, sourceEpoch)` 的索引 DB 行 + `DecisionTelemetry`
  进程内快照；**不新增表、不新增列、不做后台任务、不读 vault 文件**。呈现的是索引快照
  事实而非实时文件事实；文件变更后的新鲜度由 §5b.8 reconcile 与 coverage/job 呈现承担。
  DTO 类型单一出处 `knowledgeTypes.ts`；ProxyChannel 面随接口自动暴露（§5c 引言同形），
  `remoteServiceAccess` 无需改动。
- 未配置 vault：`configured=false`，inventory 为零值结构，recentJobs 如实返回（可能为
  空），UI 呈现既有 noVault 空态（A01 语义，不自动扫描）。

### 5g.2 库存（inventory）与结构口径

- documents/chunks 计数 = 当前 epoch `loadCoverage` 的 `indexedFiles`/`indexedChunks`
  （§5b.4 同一口径，单一查询口，不做第二份 COUNT/SUM）。
- **含 tags 文档数 / 双链总数**：从 **chunk body** 以阶段一同款纯函数重提取：
  - frontmatter 单独成 chunk（§5b.4：ordinal=0、heading_path=null、body=完整 frontmatter
    块含首尾 `---`）；文档级 tags = 该 chunk body 经 `parseFrontmatterChunkTags`
    （首行 `---` + 闭合 `---` 边界判定 + `parseFrontmatterTags`，单一出处
    markdownChunker.ts，chunker 自身同函数复用）重提取；有非空 tags 的文档计入
    `taggedDocuments`；
  - 双链 = 逐 chunk body 经 `extractWikilinkTargets` 重提取；**口径 = chunk 内去重、
    跨 chunk/跨文档累计**（与索引侧写入 FTS meta 的信号一一对应）。
  - 为什么重提取而非查 `chunks_fts.meta`：meta 是 tokenizer 产物（CJK bigram/小写词），
    无法区分 tags 与 links、无法还原目标原文；v4 迁移前的旧数据 meta 恒为空串而 body
    恒在——body 重提取对全部存量索引立即生效，且与索引快照严格一致（不读文件＝不为
    洞察引入第二份文件事实）。
- 聚合逐行流式执行（`StatementSync.iterate()`），host 内存占用与单行 body 有界，不整表
  物化；聚合逻辑为纯函数（输入=行迭代，输出=计数），可脱离 DB 单测。

### 5g.3 覆盖（coverage）

复用 `loadCoverage`（§5b.4）：hidden/symlink/notMarkdown/overSize/overQuota/depth/
truncatedFiles 逐项明细 + partial。UI 按固定顺序列出非零排除项；全零呈现「完整」，不
渲染零计数噪声。

### 5g.4 索引活动（recentJobs）

`indexRepository.listRecentJobs(db, limit=10)`：按 `requested_at_ms DESC, rowid DESC`
取最近 10 条，**任意 epoch**（与 `getStatus.job`「查看旧任务也属于诚实呈现」同口径）。
每条呈 kind/status/时长（`finishedAtMs - startedAtMs`；未结束为进行中，不预估剩余时间）/
indexedFiles/indexedChunks/reason/startedAtMs。

### 5g.5 检索与决策（decision telemetry 快照）

`DecisionTelemetry.snapshot()` 的投影子集：outboundCountTotal/cacheHitCountTotal/
fallbackCountTotal/scoredCountTotal/inputTokensTotal/outputTokensTotal（latencySamplesMs
不进 RPC 面——UI 无逐样本用途，避免无界数组过线）。**进程内事实：界面必须注明
「进程内计数，重启后清零」**；Jev 默认关闭时各项为零，如实呈现为零，不冒充有决策活动。

### 5g.6 UI 与验收

- 四区卡片顺序：库存 → 覆盖 → 索引活动 → 检索与决策。排版只用 `text-ui-*` 令牌与语义
  色 token（DESIGN.md）；窄屏 flex/min-w-0 适配；i18n zh/en 成对（A21 纪律测试锁定
  `vault.*` 键集合对等）。
- 数据获取：进入视图拉取一次 `getInsights`；`recentJobs` 存在 running 条目时以固定间隔
  轮询（与 ask 视图 job 轮询同模式），离场即停；手动刷新按钮保留；加载/失败三态保留。
- 服务不可用（host 未注册该频道/断连）：沿用既有 serviceUnavailable 错误态。

验收映射（本节新增 K-INS-\*）：

| ID      | 场景                                                                                                                                           | 期望                                                                                                                                                         | 状态                                                         |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| K-INS-1 | 服务级 getInsights：写入含 frontmatter tags 与 `[[wikilink]]` 的真实笔记并完成索引                                                             | configured=true；taggedDocuments/wikilinkCount 与写入内容精确一致；recentJobs 含本次 job 且时长=终态差值；未配置 vault 时 configured=false 且 inventory 全零 | 已实现（`packages/services/test/knowledgeInsights.test.ts`） |
| K-INS-2 | 聚合纯函数：frontmatter 边界判定、正文 `tags:` 行不误判、chunk 内去重跨 chunk 累计、job 时长（进行中=null）、telemetry 投影不携带 latency 样本 | 纯函数输入输出精确断言                                                                                                                                       | 已实现（同上）                                               |
| K-INS-3 | UI 模型：覆盖非零排除项固定顺序过滤、轮询派生（running→true/离场→false）、时长格式化                                                           | 纯模型断言                                                                                                                                                   | 已实现（`packages/ui/test/knowledgeInsightsModel.test.ts`）  |
| K-INS-4 | i18n：insights 全部键 zh/en 成对（含动态键族 exclude×7/jobKind×2/jobStatus×5，独立复核发现4 后纳入门禁）                                       | A21 纪律测试断言（键集合对等 + 静态引用齐全 + 动态键族成员清单两语言齐全）                                                                                   | 已实现（`packages/ui/test/knowledgeUiDiscipline.test.ts`）   |

## 5h. 剥离批新能力 N2/N3/N4（2026-11-11 落地，B6）

来源：specs/obsidian-vault-plugin-extraction.md §8（圈选与 S03 NO-GO 交付边界）。三条能力
共用同一批只读数据面（`IKnowledgeQueryService.neighbors` 近邻 + `getInsights` 体检扩展）
与既有分级写入路径（面板门面 CAS / L1 hook / L2 Proposal），**不新增任何写通道与存储表**。

### 5h.1 N2 Connections 相关笔记（notes 视图侧栏）

- 数据面：复用 `IKnowledgeQueryService.neighbors`（§5f.2 同一服务链，质心近邻）；面板是
  第二个消费方，不是第二条链。进入 notes 视图且有打开笔记时拉取一次（limit=8），换笔记
  即重取；不做后台轮询（近邻是一次性只读计算，无 running 态）；服务/请求竞态按代际令牌
  丢弃迟到响应（§5b.6 run 事件同纪律）。
- 呈现：侧栏「相关笔记」区列出候选（title/relativePath），`KnowledgeNeighborsStatus`
  词表直通（§5f.2）：`no_source`/`note_not_found`/`semantic_unavailable`/`empty` 各自
  如实呈现，不静默空白；`partial` 附 coverage 提示。
- **一键插入 wikilink = 用户动作经面板门面 CAS 直写**（剥离 spec §8 术语裁定：不经 L1
  ——L1 特指 agent PermissionRequest hook 自动放行）：readFile 二读取当前笔记最新内容
  （与 deleteNote 同款防陈旧）→ 追加一行 `- [[目标路径（去 .md 后缀）]]` → writeFile
  携带 expectedSha256。**conflict = 结构化冲突反馈，绝不覆盖**（验收 15）；写后的编辑器
  收敛走既有 1s 当前文件轮询回读（既有机制，不新增通道）。写入形态固定为文末追加
  `- [[path]]`：语言中立（不在用户笔记里写 UI 文案/标题）、逐条可手工删除、与 Obsidian
  常规链接语法一致。

### 5h.2 N3 缺失双链建议

- 面板建议清单 = neighbors 候选 − 当前笔记已链接目标（纯函数过滤，UI 模型
  `knowledgeConnectionsModel.ts`）：「已链接」判定 = 笔记正文存在指向该目标的 wikilink
  （完整相对路径形态或 basename 形态，`[[target]]`/`[[target|`/`[[target#` 前缀匹配）。
  建议项逐条带插入动作（同 §5h.1 CAS）；已链接项如实在册计数、不提供重复插入。
- agent 面 = `vault_neighbors` 工具（§5f.2 已锁，B5 落地）：agent 以近邻候选定位句子后
  产出建议清单；**单文件确认插入走 L1**（agent 原生 Edit 经 hook 授权）或面板 CAS。
- **批量分支（多文件）= L2 Proposal 只读 + apply fail-closed**（S03 NO-GO 交付边界）：
  本轮不冒充 Jev 自动提案 Agent（§5e.13 同款边界）；提案经既有
  `IKnowledgeReviewService.createProposal`（精确内容 + baseSha256 创建时校验）人工创建，
  apply 在 writePathEnabled=false 时结构化 `write_path_disabled`（验收 16，fail-closed
  本身即验收点，不是缺陷）。

### 5h.3 N4 Vault 健康体检（洞察视图体检段）

- **事实边界（§5g.1 同款）**：体检是当前 `(vaultId, sourceEpoch)` 索引快照上的纯图计算，
  不读 vault 文件、不做后台任务；文件实况由 §5b.8 reconcile 与 coverage 呈现承担。
  纯函数收口 `index/healthReport.ts`（输入 = documents 行 + 逐文档 chunk body 流，
  输出 = 报告 DTO；与 insightsAggregator 同款可脱离 DB 单测）。
- 口径：
  - **孤儿笔记** = 无任何入链的文档（入链 = 其他文档的 wikilink 解析到它；自指边
    source==target 不计；出链不豁免孤儿判定）。
  - **断链** = wikilink 目标（抽取函数已剥别名；解析前再剥 `#标题`/`^块` 后缀）无法解析
    到任何已索引文档。解析顺序（确定性、大小写敏感）：① relative_path 精确等值（含补
    `.md` 两种形态）② 路径后缀匹配（`=== target` 或以 `/<target>` 结尾，多候选取最短
    relative_path）③ basename 等值（多候选取字典序最小——同名笔记时链接仍解析，不误报
    断链）。
  - **空笔记** = 除 frontmatter chunk（ordinal=0）外无任何非空白正文的文档（含仅
    frontmatter 与零 chunk 形态）。
  - **上限**：每类条目数组至多 `KNOWLEDGE_HEALTH_MAX_ENTRIES = 200` 条；count 恒为全量
    计数（UI 以「数组长度 < count」如实呈现截断）；条目排序 relativePath /
    (sourcePath, target) 字典序。
- RPC 面：`KnowledgeInsightsSnapshot` 增 additive 可选 `health`（DTO 单一出处
  knowledgeTypes.ts；未配置 vault = 零值结构；新 renderer 读旧 host 按 undefined →
  空态降级）。§5g.6 四区卡片顺序不变，体检段插在「收录覆盖」之后。
- **L2 审核入口（批量分支，S03 注记同 §5h.2）**：空笔记清单提供「生成清理提案」
  （delete changes；逐文件 readFile 二读取当前 sha 为 baseSha256，单提案至多 20 条，
  体检快照与实况漂移导致文件已消失的条目跳过）→ 既有 createProposal 账本面；
  apply fail-closed 语义同 §5h.2。孤儿/断链/空笔记条目点击跳转 notes 视图对应笔记；
  归档/移动类治理在 L2 类型面上不可表达（§5e.4 L3 结构性排除），不在本轮冒充交付。

### 5h.4 验收映射（K-N2/K-N3/K-N4）

| ID     | 场景                                   | 期望                                                             | 状态                                                        |
| ------ | -------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------- |
| K-N2-1 | 打开已索引笔记 → 相关笔记区出近邻      | 候选来自 neighbors 同链；状态词表如实呈现                        | 已实现（services knowledgeNeighbors + 面板组件测试）        |
| K-N2-2 | 一键插入 wikilink（面板 CAS）          | 门面 CAS 写入成功；conflict 结构化反馈不覆盖（验收 15）          | 已实现（VaultView save + appendRelatedNoteLink 纯函数测试） |
| K-N3-1 | 建议清单 = 近邻 − 已链接               | 过滤纯函数精确断言；已链接项不提供重复插入                       | 已实现（knowledgeConnectionsModel.test）                    |
| K-N3-2 | agent 面建议                           | vault_neighbors 工具（§5f.3 VN-1..5）+ 技能指南使用段            | 已实现（B5 + 本批 obsidian-knowledge SKILL 增补）           |
| K-N3-3 | 批量 Proposal 只读 + apply fail-closed | createProposal 账本面；apply `write_path_disabled`（验收 16）    | 已实现（既有 review 面为执行路径，无新写通道）              |
| K-N4-1 | 体检口径（孤儿/断链/空笔记）           | 纯函数精确断言 + getInsights 集成断言（真实索引）                | 已实现（knowledgeInsights.test.ts）                         |
| K-N4-2 | 洞察体检段                             | 卡片渲染 counts/条目/截断提示；`health` 缺席降级空态             | 已实现（knowledgeInsightsHealth.test.tsx）                  |
| K-N4-3 | 清理提案（delete changes）             | 逐文件二读 baseSha；≤20 条/提案；漂移条目跳过；apply fail-closed | 已实现（knowledgeHealthProposal 单测 + review 既有面）      |
