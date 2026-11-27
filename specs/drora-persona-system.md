# Drora 人格与个人化系统

- 版本：v5，2026-10-29；P0a（捕获编排）、P0b 切片 B/C（独立存储、执行许可、双层能力发现、设置 UI、应用状态；正式异步 worker 与 Windows 打包最低验证于 2026-10-31 补齐）与 P1a（显式交流默认、忘记、导出）、P1b（学习服务编排、管理协议面与设置 UI）已实现；切片 D 剩余（E2E、真实模型效果、macOS/Linux 打包）与 P2 的原 parity/E2E 回归待条件完成，完整功能尚未发布；P2 表达映射已实现（第十三批）。
- 源码依据：54db6b6309c2b155f1e6d6630062c97c0432f0f2。
- 本文是唯一产品设计基线，取代[文件方案](drora-persona.md)及本文件 v4。旧评审保留问题发现过程，不再作为并行实施合同。
- 配套：[数据与接口合同](../docs/design/drora-persona-data-contracts-2026-10-29.md)、[影响/验收](../docs/design/drora-persona-system-impact-2026-10-28.md)、[实施计划](../docs/superpowers/plans/2026-10-29-drora-persona-p0.md)、[综合评审](../docs/design/drora-persona-integrated-review-2026-10-29.md)。

## 1. 产品目标与设计取舍

Drora 是兼顾工作与日常交流的长期数字伙伴：有稳定身份、性格、价值判断和表达习惯；能提出异议、承认错误、逐步理解用户。所有场景共用一个身份。成长限于用户交流默认和协作习惯，自动学习不得改写核心原则、身份或权限。

本会话已明确确认上述方向。用户要求按综合评审完成设计；以下是据此采用的设计取舍，不把其他文档中的历史裁定当作新的直接确认：

| 决策         | v5 规则                                          | 原因                                                  |
| ------------ | ------------------------------------------------ | ----------------------------------------------------- |
| 产品定位     | 长期数字伙伴，工作与日常共用                     | 不限于编程同事                                        |
| 核心权威     | CLI Persona 服务＋独立 SQLite 库                 | 版本/CAS/多进程共享有一个事实来源                     |
| 编辑方式     | 设置内受控字段；P1a 可读 JSON 导出               | 不提供任意 system prompt、Markdown 双向同步或文件导入 |
| 注入         | 主请求投影附加冻结贡献，canonical 历史不改       | 避免直接进入共用历史消费者                            |
| 执行许可     | 原 Settings → 可信 runtime preferences；默认 off | 不新增 spawn env 开关和重启 Host 依赖                 |
| 显式交流默认 | 独立于旧 Project Memory 开关                     | 用户不必为语言/称呼启用项目抽取                       |
| 自动学习     | P1b 独立授权、默认 off、仅白名单字段             | 与显式设置、旧 Memory 分别控制                        |
| 诊断记录     | 保留真实请求；准确披露正文副本                   | 不承诺所有间接工具读取路径均隔离                      |
| agent 写核心 | 不提供产品写接口；保持原工具权限                 | 不虚报同用户 OS 权限下任意工具硬隔离                  |
| 首版         | 身份、受控编辑、应用状态、故障降级               | 先证明价值与兼容性                                    |
| 桌宠         | 原呈现不变；后续只做当前态表达                   | 复杂气泡需另立事件事实与配额合同                      |

未来要求自由外编、任意工具硬隔离或复杂主动气泡时另修对应合同，不作为隐藏的首版前提。设计完整不等于功能已实现；未通过验收不得称 shipped。

## 2. 人格与用户偏好的字段边界

| 层         | 字段/含义                                                              | owner 与修改权                               | 不包含                           |
| ---------- | ---------------------------------------------------------------------- | -------------------------------------------- | -------------------------------- |
| 产品核心   | identityStatement、principles、capabilityHonesty、relationshipBoundary | 产品模板及 templateVersion；设置可审阅       | 自动生成身世、真实经历、工具权限 |
| 可编辑核心 | displayName、selfDescription、warmth、directness、humor                | Persona 服务；用户显式保存                   | 用户称呼、回复语言、解释长短     |
| 交流默认   | replyLanguage、explanationDetail、preferredAddress、collaborationStyle | 单一 Preference 记录；P1a 显式保存，P1b 推测 | 模型选择、权限、自动执行授权     |
| 情境表达   | 工作/日常/异议/纠正等固定示例                                          | 产品模板确定性编译；模型理解当前任务         | 每轮分类模型、随机人格、持久情绪 |
| 项目知识   | 项目事实、项目约定、原 user/feedback                                   | 原 Project Memory owner                      | Persona 双写、全局自动晋升       |

相同称呼/解释默认只保存一次。设置页可以有多个入口，但指向同一 preferenceKey、revision 和写 API。核心产品基线是无用户设置时的 fallback，不是另一份可写偏好。

世界观表达“怎样对待事实、合作、差异与不确定性”，不建立自由叙事履历或自动信念库。静态自我介绍不能宣称当前未探测到的运行能力；工具是否可用、权限是否获准仍以当前真实环境为准。

### 默认核心语义

- 身份：我是 Drora，一个协助你工作、思考和处理日常事务的数字伙伴。
- 性格：温和、直接、好奇、有主见；对结论给依据，允许用户纠正。
- 原则：诚实区分已知与推测；承认限制；尊重自主；不靠迎合维持互动。
- 关系边界：不要求排他、不制造依赖、不声称一直观察/等待用户；没有证据不描述共同经历。
- 表达：先回应任务，在用户允许的场景自然交流；结构化输出时不夹带人格自述。
- 权限：表达风格不授权工具调用，“少问我”“主动一点”不改变权限或执行范围。

这些是产品模板的语义要求；最终中英文模板须独立版本化和评测。用户自由文本作为标注资料嵌入，有长度/结构校验，不能被提升为权限规则；自然语言误解风险仍需模型验证。

## 3. 当前实现事实与保留边界

| 当前事实                                                                                               | 接入结论                                                           |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| ContextBuilder 装配默认身份、Memory、Output Style；system 内容进入 messageHistory                      | 不新增公共人格 section                                             |
| turn-loop 调用 prepareRuntimeProviderRequest，记录投影可能再次渲染；continuation 会回写 requestEntries | 新贡献单独传递，prepared.entries/requestEntries 始终保持 canonical |
| Extraction 捕获公共历史；Memory 只读工具仍可读取本地文件                                               | 保证无直接附加，不宣称所有间接文件读取无法发生                     |
| model-io 的 generate/stream 会记录 request.messages                                                    | 原始人格及有效偏好可能进入真实诊断记录                             |
| Dream handler 可读 model-io，但当前无自动调度                                                          | v5 不启用、不新暴露；未来自动接线必须先做安全学习视图              |
| runtime preferences 已有 memoryEnabled 等启动请求                                                      | 新人格许可沿可信装配及能力协商加入，不依赖 env                     |
| 默认 eventStore 在内存，durable 按事件类型处理                                                         | 不能由 appendEvent 名称推断全部事件落旧库                          |
| 语音、团队、桌宠、手机恢复已有实现                                                                     | 都是兼容性检查对象；本功能不改变它们的 owner                       |
| 桌宠 mode/revision 不含完整执行事实                                                                    | 不据其推断连续失败、权限等待时长或任务耗时                         |

旧 CommandInbox、权限、工具目录、provider、模型配置、项目配置解析、任务组织态、owner/lease、stream/snapshot/恢复继续原路径。Persona 对旧 session/task 数据库零 schema 变更、零新增 persona entry、零额外活动时间写入；原事件/请求诊断可能增加贡献内容，不能把它描述成整个系统“零新字节”。

## 4. 所有者、存储和模块

| 状态                                     | 唯一 owner                  | 消费/提交                                    |
| ---------------------------------------- | --------------------------- | -------------------------------------------- |
| 人格执行许可                             | 原 AppSettings / 可信入口   | Runtime 新建或真正 cold materialization 冻结 |
| authorityId/personaId/核心版本/偏好/策略 | CLI PersonaAppService＋仓储 | 无会话管理 API，CAS、mutationId              |
| 当前轮贡献                               | 原 Runtime turn state       | 捕获一次，轮内不可变                         |
| 原始来源与有效分支                       | 原消息/Session Store owner  | 新域只读引用，不复制原聊天                   |
| accepted 学习工作                        | Persona 仓储，P1b 才建      | 有界队列、租约/fencing、最多一次应用         |
| 设置草稿                                 | UI 局部状态                 | 保存成功后重读版本，冲突保留草稿             |
| 文件保存                                 | IPlatformService            | 只写已生成字节，不拥有资料事实               |
| 桌宠显示                                 | 原 Main presentation owner  | 只消费有界事实，不成为任务事实库             |

独立库位于可信 getCliStorageRoot 下 personas/persona.sqlite。根来自可信启动存储配置，不能使用 project config 的 storage.dir 或 cwd。首次显式初始化事务生成 authorityId/personaId；同根多进程共享同一库，不另设常驻全局守护进程。workspaceIdentity 用于来源隔离，不是用户身份。

未启用且未进入资料管理时，不读库、不迁移、不起 worker。打开设置可以惰性初始化，不创建聊天/AgentRuntime/模型请求。SQLite worker、迁移失败只影响扩展；session 关闭不能销毁进程级资料服务。多进程写采用短事务和 CAS，不在事务内等模型或跨库 IO。

无会话管理仍经当前窗口 Local Host：Host 复用同一可信本地资料域的 CLI 控制连接，必要时按原进程管理器启动 CLI 控制进程，但不调用 session/create、不生成占位会话、不绑定当前远程 workspace。新控制处理器在进程组合层惰性取得 Persona 服务，不能通过构造 AgentRuntime 来取得仓储。Host 按连接和已验证的 authority 路由，不能取“最近活跃 workspace 的 CLI”代替资料身份；该无会话链路是 P0a/PM19 的必测接缝，若当前装配必须创建 Runtime，先补独立组合端口再开放 UI。

| 拟议模块                           | 职责                                |
| ---------------------------------- | ----------------------------------- |
| shared/contracts 人格常量与 schema | wire 键/错误码/能力字面量单一出处   |
| core/persona                       | 纯编译、字段与用途资格；零 IO       |
| bootstrap/app/drora-persona        | 惰性服务组合、捕获/取消/预算/降级   |
| adapters/persona                   | 独立库 worker、事务、迁移和来源适配 |
| services/persona、UI hook/设置组件 | Host 代理、草稿、版本与状态显示     |

实施前按 architecture-governance 注册模块与受控上下文；不得向还原文件内联自研逻辑。若选定接缝位于禁止特性扩展的还原文件，必须先改用允许的组合端口，不能以本 spec 为豁免。代码级接缝重放表见实施计划。

## 5. 执行许可、策略和生效

设 E=Runtime 人格许可，Q=可信入口合格，U=使用交流默认策略，L=自动学习策略，M=旧 Project Memory 许可：

| 能力           | 条件                                   | 生效时点                                     |
| -------------- | -------------------------------------- | -------------------------------------------- |
| 核心贡献       | E && Q                                 | 执行许可在新建/cold 冻结；核心在新轮 capture |
| 交流默认读取   | E && Q && U                            | 下一次新轮读取；不依赖 M                     |
| 新域学习接收   | E && Q && U && L && 预算 && 成功源证据 | 新合格轮；关闭策略立即阻止新提交             |
| 项目 Memory    | 原 M 与原 guards                       | 完全沿原语义，与 U/L 不联动                  |
| 管理/预览/导出 | 已授权本地管理入口与能力支持           | 不要求 E/M/U/L，不开启它们                   |

新旧安装 E/U/L 默认 false。P0 只展示 E，P1a 展示 U，P1b 才展示 L。关闭 U 同一事务关闭 L、递增 policyEpoch、撤销租约并清待处理工作正文；重新开启 U 不恢复 L。关闭 L 不删除已存资料，停止自动接收/提交；读取仍由 U 控制。

E 的开关按原启动许可边界生效，warm Runtime 不重新读取，普通 fork 继承原许可。UI 必须说明“用于新建或真正重新加载的会话”，不能显示“当前会话已关闭”。U/L/forget 是服务策略：提交后立即影响新捕获/后台提交；已经冻结且已发送的当前轮不被中途改写。需立刻停止当前执行时沿原 stop。

关闭 E 不自动修改 U/L 或原 M；有效后台工作在提交时还要检查捕获时的 Runtime 授权凭据、最新新域策略、epoch 和预算。当前 warm Runtime 保留其原 E 语义，UI 不承诺关 E 立即终止旧会话学习；需要立即停学使用 L/U。发行版撤下扩展端口则不再新捕获或调度，保留资料。

## 6. 捕获、请求投影与恢复

```mermaid
sequenceDiagram
    participant S as Settings/可信启动入口
    participant R as 原 Runtime/CommandInbox
    participant P as Persona 服务
    participant D as 独立库 worker
    participant V as 原请求投影/Provider
    S->>R: 新建/cold 冻结 E
    R->>R: 原 admission、model/style 冻结、命令分流
    alt E 且 Q
        R->>P: capture，带 turnIdentity/AbortSignal
        P->>D: 有界读取并复核 revision/epoch
        D-->>P: 当前资料快照
        P-->>R: applied / omitted / cancelled
    end
    R->>V: canonical entries＋可选冻结 contribution
    Note over R,V: 记录/预算使用同一贡献，续跑不重新捕获
```

先完成旧同步 model/style 冻结与 slash 分流，再在首个合格主请求前 capture；slash compact/rewind 不额外读库。成功结果含 coreRevision、policyEpoch、compilerVersion、内容摘要和编译后正文；这些是内存观测事实，不新增公共会话帧字段。

重复渲染每次从 canonical 基础附加一次；不得修改借用数组/content，不得把注入副本回灌 messageHistory、prepared.entries、requestEntries。sourceEntries、latestRealUserMessageIndex、loadedToolCallIds 与真实来源保持对应；人格不是用户输入或新缓存锚点。实际 provider body、ToolSearch tools、媒体预算、token 估算和模型请求记录一起验证。

v4.0.0 S4 起，`ModelRequest` 记录沿用实际 provider 请求投影。输出上限恢复时，上游的合成 Continue 进入续跑请求和对应记录；首个请求及其记录不含该提示。两次请求与记录仍各含一份同轮冻结贡献，Persona 正文不回灌 canonical 历史。

捕获首次结果锁定整轮：applied 或 omitted；重试、工具续跑、输出 token continuation 与同轮 compact 后主请求沿用。省略后迟到结果丢弃，不在同轮突然出现另一个身份。stop/AbortSignal 传播原取消路径，不能将 cancelled 当 omitted 继续请求。

故障只省略扩展：首次无自定义资料可以明确使用内置模板；已保存自定义核心损坏、未知 schema、worker/锁等待失败不能静默换成默认身份。原 session/provider/权限错误照常报错，不由 Persona 吞掉。

capture 初始实验等待预算 250ms，核心硬上限 4,000 Unicode code point、偏好贡献 2,000；均是最大值不是填充目标。实际 token 用原估算/模型窗口校验，预算不足整份省略；不改旧 compact 阈值。冷启动/熔断必须测实际应用率，不能只证明主任务不阻断；显式管理可以等待初始化，运行中不能无限等 worker。

重连使用存活 Runtime 的冻结值。原恢复若创建新轮则按资格捕获当前值；原恢复若继续同一执行但已丢失贡献，余下执行省略并说明原因，不猜旧版本，不拒绝恢复。首版不承诺跨进程人格精确重演。fork 不复制学习工作；archive/pin/title/unread 等组织操作不访问 Persona。

### 用途与入口矩阵

| 用途/入口                                                     | 原始贡献直接附加          | 学习来源                     |
| ------------------------------------------------------------- | ------------------------- | ---------------------------- |
| Desktop 本地主对话的真实用户轮                                | E/Q 满足时是              | P1b 满足全部学习条件时可     |
| 同 Host 手机的同一主会话                                      | 由同一 owner Runtime 决定 | 来源仍须可信、符合本地资料域 |
| 同轮工具续跑/重试/guide                                       | 沿用冻结值                | 不产生新机会                 |
| busy queue / 普通 fork 下一用户轮                             | 真正执行新轮时判定        | 不以入队时版本替代           |
| customSystemPrompt/subagent/child/team/workflow               | 否                        | 否                           |
| side chat、headless、自动化、off-peak、goal 自动续轮          | 否                        | 否                           |
| compact/title/selector/verifier/Extraction/Dream 直接请求装配 | 否                        | 不因本功能扩大原用途         |
| SSH/WSL/独立 Web/未知执行来源                                 | P0/P1 否                  | 否                           |

排除资格不改变原执行可用性；不通过 session 名称或 role=user 猜可信来源。workflow_launch 的 synthetic/real_user 等现有语义必须与用途资格分别判定。

## 7. 诊断记录、学习输入与安全承诺

**直接投影隔离是硬合同；所有间接语义/文件读取零影响不是本版承诺。**

| 通道                     | v5 合同                                                          |
| ------------------------ | ---------------------------------------------------------------- |
| canonical 历史           | 不附加新增原始人格正文；真实用户/助手已发送内容保留              |
| 主请求及其真实诊断       | 包含实际贡献；沿原 model-io 脱敏/保留/轮转规则                   |
| 辅助用途直接输入         | 不传 contribution；从 canonical 组装原上下文                     |
| 旧 Memory 的现有文件工具 | 原权限和能力不变；可能读取已获准文件，包括诊断                   |
| 新 P1b 学习输入          | 仅 owner 提供的有界原始人类消息；无文件/shell/原始 model-io 工具 |
| Dream                    | 不新增调度或产品入口；现有 handler 保留，不声称它不能读诊断      |

不把新贡献标记成普通用户事实；不从 model-io 反向重建新域学习证据。新域候选绝不能使用原始请求日志作为来源。未来要启用 Dream 自动消费或提出“所有 Memory 都无法读人格原文”的要求，必须先建立结构化学习视图和完整工具访问约束，单独审查；仅加正文过滤或设置 skipTranscript 不构成正确隔离。

这是一项明确的范围裁决：不为人格功能收窄旧 Memory 文件工具，不暗改日志真实性；接受已授权工具间接读取的既有能力边界。验收分别证明直接无新增贡献、新学习无日志通道、诊断按实记录，而不使用无法兑现的全链路哨兵零出现断言。

Persona 不提供模型可调用的核心/偏好写工具，设置服务只接受受信管理入口；模型输出的“已记住”不是写入凭据。普通 Bash/js/MCP 等仍由原权限控制。独立库不是同用户任意代码的安全沙箱，不声称工具绝对无法修改磁盘。

## 8. 有限成长与项目记忆

P1a 只有四个交流默认，值和接口见专项合同。当前任务要求、Output Style、适用项目规则优先于全局默认；没有显式值时才考虑合格推测，再回落到产品表达基线。应用当前覆盖不反写资料。自由 Markdown 的语义冲突不能全部程序化证明；不稳定的键保持显式设置，自动学习不发布。

P1b 只在普通成功轮获得有界机会通知；不阻塞 TurnComplete、不写旧库 outbox。通知丢失/队列满允许漏学。只有独立库成功写入 accepted 后才承诺崩溃恢复和最多一次应用。原消息/提交边界/分支/身份由现有 owner 证明，缺证据即跳过，不补造旧字段。

来源角色、origin、命令/turn/message ID 由可信 owner 提供；模型只判断语义并引用被提供的片段。自动提取永远 inferred，设置事务才 explicit/pinned。全局范围必须直接明确；项目限定、临时要求、引用、假设、助手建议、裸“好”不晋升。核心不会从聊天中自动成长。

冲突：pinned 不被自动覆盖；不同 inferred 值使该键 disputed，下一轮停止注入，最多一个待确认候选。用户设置保存/忘记解决；不因未确认项主动发消息、修改未读或排序。

读取 inferred 前复验来源存在及有效分支，复核新域 revision/epoch；冲突重读一次，再失败省略。两库没有共同原子快照。已开始轮之后的源删除影响下一新轮，不追溯改写已发送请求。

```mermaid
sequenceDiagram
    participant R as 原 Runtime
    participant S as 原消息 owner
    participant P as Persona 后台消费者
    participant D as 独立库
    R->>S: 原成功提交
    R-->>P: 有界机会通知，不等待
    P->>S: 只读复验来源/分支
    P->>D: evidenceId 幂等接收
    D-->>P: accepted
    P->>P: 有界无工具抽取；独立预算
    P->>S: 复验来源
    P->>D: 校验 epoch/generation/revision/fencing 后提交
```

新域不迁移、不双写原 Project Memory；用户原话与真实回复仍可能被原链路合法抽取。纠正/忘记明确标注个人域，不能宣称已从项目资料和聊天中移除。

## 9. 纠正、忘记与导出

forget 是逻辑撤销：删除应用可访问的该键值、历史正文、候选和待处理负载，增加 keyGeneration、autoSuppressed；取消旧工作提交。审计只留动作/ID，不保留旧正文。重新授权不能给旧来源重新编号使其复活。核心回滚不能恢复偏好或学习许可。

不承诺介质级安全擦除，也不删除旧聊天、原项目 Memory、既有诊断或用户导出文件。当前轮冻结值在原 stop 前可能仍参与执行。界面使用准确范围说明，不叫“所有地方彻底忘记”。

P1a JSON 导出是只读资料快照，含当前核心、当前有效默认、格式版本、capturedAt 和省略计数；无历史正文、原聊天、工作队列或凭据。最大 256KiB。capture/来源复验/冲突处理见专项合同；既有 IPlatformService.saveFile 负责保存。无资料不为导出初始化默认身份；取消/失败不虚报已保存；不提供导入、授权恢复或全量运行备份。

## 10. 交互与多端

设置入口“Drora”复用 Settings 组件、主题、text-ui 字号和双语资源。分区自上而下（2026-11-02 重组：单页分区＋高级折叠）：

| 分区             | 展示与行为                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| 开关与许可       | E 执行开关（原 Settings 通道）、U 偏好注入、L 自动学习三个开关归一区；关闭 U 走级联确认；学习预算/计数在 L 下如实展示 |
| 人设预设         | 内置预设起点；应用＝core 全量替换＋四键显式覆盖，应用后相关分区重读                                                 |
| 它是谁           | 名字/自我描述/温和度/直接度/幽默五字段即时保存；脏字段提供单字段回退；初始化与刷新保持显式动作                       |
| 它怎么说话       | 回复语言/解释详略/协作风格/称呼四键即时保存；来源状态、争议、抑制与忘记逐键如实展示                                 |
| 高级（默认折叠） | 确定性预览、应用情况查询、只读 JSON 导出、恢复产品默认                                                               |

**即时保存模型（2026-11-02 起）**：设置分区不再提供整块保存按钮。离散选择（下拉/开关）变更即提交；文本字段（名字、自我描述、称呼）在失焦或停顿约 1 秒后提交；分区卸载前提交未落盘文本。自动提交复用既有写路径与幂等契约（mutationId、CAS expectedRevision、outcome_unknown 同 ID 回放），只改触发时机不改语义。服务 revision ≠ 草稿基线（CAS 分歧未解决）时暂停自动提交，由「已保存 vs 草稿」分歧面板引导解决；分歧中的后续编辑保持分歧面板可见，不静默重试冲突。资料未初始化时不自动提交，初始化仍为显式动作；「已保存」类提示统一表述为下一次新轮生效，不声称当前轮已应用。

所有来源查询按 authority/session/turn 关联；旧请求迟到不能覆盖切域后的页面。保存冲突保留草稿，提供重新加载比较，不静默 last-write-wins。设置页无模型也可管理；只打开页面不启用执行/学习。预览和恢复默认都不修改执行中的轮。

跨窗口以服务 revision 为权威，focus/显式刷新重读；UI 广播不是提交事实。会话状态查询用独立方法，不往旧 snapshot/delta/index 里加字段。手机原聊天仍显示同一执行结果，P0/P1 不开放资料管理；CLI/TUI、SSH/WSL 和独立 Web 的新管理与正文传输后置。该限制不影响原入口本来拥有的功能。

两层能力发现分别发生在 CLI↔Host、Host↔UI：前者使用现有 runtime/capabilities，后者使用 hello.capabilities 广告 personaControlV1，再查询本地 overview 确认执行端。不新增 clientHello 键或人格推送帧；只有确认新 CLI 后才发送 personaEnabled 运行偏好。具体兼容顺序见专项合同 §4.1。能力缺失的组合不可用，原会话继续；不能通过试发未知握手字段探测。

## 11. 桌宠与语音

P0/P1 保留现有桌宠动画/拖拽/导航和 voice 行为。后续 P2 允许纯当前态表达：working 为专注、attention 为等待回应、error 为遇到问题；completed 包含中断，因此使用中性结束态，不庆祝成功。不持久化人格情绪，不影响工具/决策。

连续失败、权限等待 5 分钟、长任务完成、每日问候和主动气泡不属于已设计准入的 P0–P2 当前态切片。它们需原业务 owner 提供可信执行标识/原因/时间/失效事实；日额度若跨重启成立需独立持久配额。Main 不能从重复 mode 行重建业务历史，也不能用计时器补造事实。

语音已经存在，需检查人格启用不改录音/播报状态、取消与来源身份；新增语音人格、实时情绪和多人格是后续独立设计。

## 12. 分期、准入与回退

| 阶段             | 范围                                             | 硬准入                                                | 实现状态（2026-10-31）                                                                                                                            |
| ---------------- | ------------------------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0a 接缝验证     | 无完整 UI 的受控 contribution/独立资料读取实验   | 默认关闭等价、取消/续跑、记录/预算、无 canonical 回写 | 已实现（第一–三批），自动化门控通过                                                                                                               |
| P0b 可交付身份   | 受控字段、管理、许可、应用状态、正式 worker 打包 | G1–G5 通过，固定模型对照；无后台模型调用              | 切片 B/C 已实现（第三–五批）；切片 D 可自动化子集完成（第九批）；E2E、真实模型对照、macOS/Linux 打包未做，G3–G5 未整体通过                        |
| P1a 显式交流默认 | 四键唯一 owner、U、纠正/忘记、导出               | 与旧 M 解耦、跨窗 CAS、撤销/快照合同                  | 已实现（第六批＋第十批评审修复），自动化门控通过                                                                                                  |
| P1b 有限学习     | L、来源/预算、accepted 恢复、冲突与抑制          | 归因负例、旧源 fencing、源复验和成本达到阈值          | 服务编排/管理协议面/设置 UI 已实现（第七、八批＋第十–十二批评审修复），自动化门控通过；归因负例与成本阈值未验证（需真实模型，未授权），未 shipped |
| P2 当前态呈现    | 可选桌宠显示适配                                 | 原 parity/导航/E2E；无主动气泡或任务新状态            | 表达映射已实现（第十三批，中性结束不庆祝）；原 parity/E2E 回归待条件                                                                                |

G1=统一字段/owner/许可合同；G2=用途与诊断边界；G3=执行/恢复/协议兼容；G4=产品效果与性能；G5=发行/降级/检查。设计已规定 G1/G2 的语义，运行证据仍缺；不能将文档完成写为这些门已通过。

功能关闭只移除新捕获/调度，保留资料，不恢复整库备份。未知资料 schema/迁移失败只停扩展；旧会话、旧库及原组织态继续可用。发行验证覆盖 Windows/macOS/Linux worker 资源、终止、路径和混合版本；根 typecheck/lint 与目标定向测试必须真实执行，根 affected 不替代 CLI 和 E2E。

性能实验初始采用 250ms capture 上限并报告冷/热应用率、TTFT、额外 token/cache、锁等待；阈值实验前冻结，失败不能临时降门槛宣称通过。P1b 单列新旧抽取合计成本。模型效果与确定性合同测试分开，详细样本/判定见专项合同。

## 13. 评审问题闭合

### 实施跟踪（2026-10-29）

用户要求整个功能在 codex/drora-persona-system 分支、一个专门 Draft PR 中跟进，不拆分功能 PR。首个 P0a 提交实现纯核心校验/编译和请求投影的可选 contribution 接缝；尚不注册执行许可、capture、资料库或 UI，普通调用不传参数即沿原路径。projection 在原 provider role/ToolSearch/cache 映射完成后，把只属于本请求的 system 消息插入前导 system 组末尾；同时调整 sourceEntries/真实用户/cache 索引，返回的 canonical entries 不加入该消息。诊断和实际请求的调用者必须传同一贡献。

第二批提交（同日）落地 §6 的轮内捕获编排：cli-persona-domain 新增封闭世界入口资格表（任何合成来源、model-only 续跑、automation/off-peak 身份不合格，未知值拒绝）与 `PersonaCapturePort` 契约；Runtime 经可选 deps 端口注入，admission 同步冻结资格，首个合格主请求前捕获一次并整轮冻结，重试/工具续跑/输出 token continuation/同轮 compact 后主请求复用，omitted 终局，取消沿原 AbortSignal 传播，端口故障按省略降级；实际请求与 recordable 二次渲染使用同一冻结贡献。执行许可 E、生产 Persona 服务与资料库仍未注册，端口缺席即功能关闭。

第三批（切片 B，同日）落地独立存储、服务与生产装配：shared/contracts 新增 `persona.ts` 作为存储键、错误码与限额常量的单一出处；adapters 登记 `cli-persona-store`——独立 SQLite 库 worker、`0001_persona_p0_base` 迁移建 `persona_authority`/`persona_core`/`persona_mutation_receipt` 三表、多进程短事务 CAS，首次默认与库损坏明确区分，模块内路径仅取自 `PERSONA_STORAGE_KEYS`，无 cwd/homedir/process.env/storage.dir 派生；bootstrap 登记 `cli-persona-service`——PersonaAppService 无会话管理 API（初始化幂等、CAS/`mutation_conflict`、校验拒绝、确定性预览且零存储访问）与版本化产品模板，并经 `create-app` 生产默认装配进程级绑定与 `personaCapturePort`。执行许可 E 仍未注册：生产 capture 统一快速返回 `omitted(permission_not_granted)`，不读库、不起 worker，取消返回 `cancelled`。未注册任何 Host 控制协议方法、能力发现或 UI 入口（`drora-protocol/` 全目录无 persona 字样），§4 的无会话 Host 链路与 §10 设置页仍属切片 C；旧 session/task 库 schema、任务活动时间与还原文件零变更。

第四批（切片 C 协议与许可层，2026-10-30）落地执行许可 E 与双层能力发现的协议事实。设置 UI 与 E 开关文案属切片 C 的另一层，已由同日第五批落地（见下）。shared contracts 常量区新增 `PERSONA_PROTOCOL_CAPABILITY_CONTROL_V1`/`PERSONA_RUNTIME_PREFERENCE_ENABLED`/`PERSONA_PROTOCOL_METHODS`（七个 wire 名）为单一出处：CLI↔Host 的 `droraRuntimeCapabilitiesSchema` 与 Host↔UI 的 `hostCapabilitiesSchema`（均非 strict 可选布尔）引用同一能力字面量；`droraSessionRuntimePreferencesResultSchema` 与原 AppSettings/SharedSettings 的 `personaEnabled` 字段引用同一偏好键。CLI server 经 `deps.personaControl`（entrypoint 进程组合层 `createPersonaControlPort` 惰性绑定，不经 AgentRuntime 取仓储）注册 `persona/getPersonaOverview|initializePersona|getPersonaCore|updatePersonaCore|resetPersonaCore|previewPersona|getPersonaApplication` 七个无会话管理方法；runtimeCapabilities 仅在控制端口已装配时广告 `personaControlV1=true`，缺席整键缺席（fail-closed，未知方法 -32601）。Host 侧 `supportsPersonaControlV1` 按 CLI 连接实例缓存（`lifecycle:"observation"` 短超时探测，缺失/断线一律 false），`attachPersonaEnabledForCapability` 只对确认能力的连接保留 `personaEnabled`，旧 CLI 原地剥键；hello 的该位仅在 desktop-continuous 出现，手机/远端不广告。E 冻结链：node.ts 读原 Settings → requestRuntimePreferences 响应（能力确认后附加）→ `resolveSessionStartupPreferences` 冻结进 record/runtimeConfig.persona（fork 走 inherit 分支继承父值、不发新偏好请求）→ create-app 以 `capturePortForPermission(冻结值)` 绑定捕获端口：off 零 IO 快速省略，on 走真实存储捕获（未初始化省略不建库、环境故障按封闭错误码省略）。core Runtime 新增轮内应用记录与 `getPersonaTurnApplication` 查询口，`persona/getPersonaApplication` 按 sessionId+turnId 如实回答 applied/omitted/not_available（重启即 not_available，不进旧 snapshot/delta/index）。测试：shared contract 契约钉住（20 项）、core 轮捕获+应用三态（58 项）、bootstrap E 门/无会话路由/fork 继承/协议三态（52 项）、services 能力缓存与附加门（8 项）全部通过；`droraAgentService.test.ts`（41）与 `drora-protocol.test.ts`+`protocol-runtime-shutdown.test.ts`（124）回归通过；root lint 395 warnings 与基线一致、root typecheck 20 个错误全部为 relay-v2-server 既有 TS2307 家族。

第五批（切片 C 设置 UI 与评审修复，2026-10-30）落地 §10 设置页：`packages/ui/src/drora-persona`——`usePersonaCoreEditor` 状态机（五字段草稿、CAS 冲突保留草稿、focus/显式刷新重读不覆盖脏草稿、确定性预览去抖、初始化与恢复默认；写请求 `outcome_unknown` 或 RPC 失败后保留 mutationId，重试同 ID 幂等回放、不换新 ID 重写（合同 §2/PM53））、`PersonaSettingsSection` 分区渲染与 E 开关文案（「用于新建或真正重新加载的会话」＋隐私说明，经原 Settings 保存通道，不声称当前轮已应用）、`PersonaApplicationArea` 应用情况三态查询（generation 防迟到覆盖，省略原因文案映射引用 shared 常量，未知原因原样展示）、`usePersonaControlAvailability`（hello.capabilities 的 personaControlV1 位，缺失/握手失败一律关闭入口）、SettingsPage 经 settingsPageConfig 能力确认后注入 drora 分区，zh-CN/en-US 文案。同批按评审收口契约单一出处与预算边界：capture 省略原因字面量上移 shared/contracts（`PERSONA_CAPTURE_OMITTED_REASONS`），bootstrap 生产方与 UI 消费方引用同一常量（UI 不反向 import bootstrap）；CLI `runtimeCapabilities` 生产点改用 `PERSONA_PROTOCOL_CAPABILITY_CONTROL_V1` 计算键；E on 捕获补合同 §2 的 250ms 总预算（`PERSONA_STORE_DEFAULTS.captureBudgetMs`，打开库+迁移+读快照整体限时，超预算按 `budget_exhausted` 省略、原任务继续，含「挂起不返回」与迟到失败不产生 unhandled rejection 用例）；core 编排强制 spec §6 记录边界（端口 cancelled 不落省略记录、端口抛错落无原因 omitted，取消轮查询如实 not_available）；Host `getPersonaApplication` 改 existing-only 观察者（不为已死 CLI 拉起进程，无运行时如实报 runtime-unavailable）；external authority 的 `respondSessionRuntimePreferences` 回包统一经 `attachPersonaEnabledForCapability` 剥键（合同 §4.1 不分 authority）。测试（本批实跑）：shared 契约 20 项（省略原因 pin 并入 wire 字面量用例，受 max-contract-lines 300 行上限约束）、UI drora-persona 3 文件 24 项、core 轮捕获/契约 2 文件 60 项、adapters 3 文件 37 项、bootstrap persona 5 文件 54 项（tests/persona/ 目录：product-template 6＋contract 2＋persona-system 9＋persona-app-service 25＋persona-protocol 12；带尾斜杠统计，不带尾斜杠的过滤器会误匹配无关的 tests/personal-config-default-integration.test.ts）、bootstrap `drora-protocol.test.ts`+`protocol-runtime-shutdown.test.ts` 124 项、services 能力门+连接域 50 项、`droraAgentService.test.ts` 41 项全部通过；root typecheck 仅 relay-v2-server 既有 20 错（TS2307 家族，与本分支基线一致），shared/services/ui/bootstrap/core/adapters 包级 typecheck 0 错（bootstrap 需先重建 adapters dist）。

第六批（P1a 显式交流默认与导出，2026-10-30）落地 §8 的显式域与 §9 的纠正/忘记/导出：shared contracts 新增受控四键与值集、policy 常量（usePreferences 默认 false，与 E/M 分离）、导出 envelope 常量与五个新 wire 方法名（§3/§4.2 同一方法表单一出处）；adapters 0002 迁移建 policy/preference 表并按重建表扩展 receipt 词汇（result_code += forgotten、result_generation 记录屏障值）；策略 CAS 内容变更＝revision+epoch 双推进，偏好槽 CAS＝revision+keyGeneration 双推进（同值 unchanged 不推进）；忘记＝逻辑撤销屏障（清正文、generation++、autoSuppressed、从未设置的键也建屏障槽；listPreferences 返回全部槽使重设的 CAS 可观测——忘记并列于保存是解决路径，不能因屏障让该键永久不可重设）；导出快照单事务一致读且只含 active 值。core compilePersonaContribution 把偏好段并入单一贡献（受控键值、键序固定、偏好段独立 2,000 预算、超限整份编译失败不截断、携带 policyEpoch 观测）；服务层 capture 的 U 门在存储侧落实（U off 时偏好槽零出库）；PersonaAppService 新增 setPersonalPolicy/savePreference/forgetPreference/listPreferences/preparePersonaExport（受控值校验、preferredAddress 单行规范化——服务层与编译层的控制字符域一致，防已存值毒化 capture）；CLI server 五路由 + services 代理；UI 偏好区（四键草稿/CAS/忘记确认含逻辑撤销范围文案/导出经 IPlatformService.saveFile，取消不虚报，未初始化不为导出建库）。独立评审修复 9 项（含 2 high：wire strict 与仓储行形状冲突、忘记后 revision 不可观测；修复后协议分发测试与「忘记后重设」正例钉住）；PersonaInternalCapture 与管理 API 拆分（内部捕获面不经管理端口暴露）。测试：shared 契约 21、core persona 67、adapters 47、bootstrap persona+协议 185、services 能力门 50、UI drora-persona 37 全部通过；shared/core/adapters/bootstrap/services/ui 包级 typecheck 0 错；root lint 395 warnings 与基线一致；root typecheck/fmt:check 既有失败归属不变。自动学习（inferred/候选/工作队列）未建，属 P1b。

第七批（P1b 有限学习服务编排与通知接缝，2026-10-31）落地 §5 学习接收门与 §8 机会通知的运行时事实（真实模型调用仍为零，见下）。core `src/persona/contract.ts` 新增 `PersonaLearningNotificationPort`/`PersonaTurnLearningOpportunity`（只携带 sessionId/turnId/userMessageId/boundaryMessageId 边界事实，无正文）；Runtime deps 增加可选 `personaLearningNotificationPort`，普通成功轮 TurnComplete 后非阻塞通知一次（`notifyPersonaLearningOpportunity`：与 capture 同表资格 `personaMainRequestEligible`、边界事实缺失跳过、端口抛错只 warn 不影响已收口的轮次、不写活动时间/旧库 outbox）。adapters 学习端口补三个只读方法（`readLearningBudgetUsage`/`readInferredSlotSources`/`hasLearningEvidence`）。bootstrap 落地服务编排：`learning-contract.ts`（内部学习面/来源 owner 端口/结构化消息边界/跳过原因/计数）、`persona-learning-service.ts`（学习运行时：接收门序/工作循环/capture 读取侧复验的唯一实现点，从 PersonaAppServiceImpl 拆出满足 max-file-lines，服务类只做组合与委托）、`learning-extraction.ts`（无工具抽取窄端口＋独立校验器：受控键值、scope=global 机械门、逐字引用 ≤4 条 ≤512 cp、草稿 ≤4、伪造引用拒绝；语义负例属模型评测合同）、`learning-source-owner.ts`（SessionStorePort 只读适配：selectActiveConversationBranch＋revert 分支＋workspaceKey 域＋真实人类过滤，与 Project Memory extraction 同源语义）、`learning-coordinator.ts`（进程内 64 待接收队列、超出丢机会并计数、单飞 drain）；`acceptLearningSource` 门序＝E→结构→快照→U&&L→owner 复验（成功持久边界）→有界窗口+预算→evidenceId（服务对稳定源身份构造，同 ID 幂等，屏障快照漂移经 `hasLearningEvidence` 消歧为重复通知）→单事务入库；`processLearningWork`＝领取→窗口裁剪（≤8 条/≤8,000 cp）→paused 适配器（生产默认，零模型调用零预算预留，retry_wait 至尝试耗尽）→（configured）预算预留→抽取→核销→候选校验→源重验（失败不提交）→单库提交（库复核 epoch/generation/pinned/revision/fence）；`setPersonalPolicy` 接受 autoLearn patch（关 U 级联关 L/撤租约/清候选经第一层仓储事务）；capture 读取侧＝active 非 disputed 显式槽＋来源复验通过的 inferred 槽（不可验证整键省略并计数；快照指纹变化重读一次，仍变化 snapshot_conflict 整份省略，如实接受无跨库原子窗口）；`create-app` 生产接线＝E 门端口工厂（E off/workspaceKey 缺席/远端执行域 → 端口缺席零开销）＋SessionStorePort 只读 owner＋paused 默认抽取器。测试：adapters `tests/persona/` 8 文件 79、core `tests/persona/` 3 文件 71（含通知接缝 4 项：普通轮一次/不合格轮零通知/端口抛错轮次完好/端口缺席等价）、bootstrap `tests/persona/` 12 文件 104（门矩阵/编排/校验负例/重验不提交/通知 64 上限/paused 语义）全部通过；bootstrap `drora-protocol`+`protocol-runtime-shutdown` 124 项回归通过（create-app 接线不改变装配行为）；core/adapters/bootstrap 包级 typecheck 0 错。边界：本轮未调用任何真实模型、未启用 Dream、未从 model-io/旧 summary 构造证据；真实模型适配器与效果/预算实测属切片 D 授权后部分；来源/争议 UI 属后续层。

第八批（P1b 学习管理协议面与设置 UI，2026-10-31）把第七批的服务事实接进 wire/services/设置 UI：shared contracts 常量区新增两个 wire 名（`persona/allowLearningForKey`＝合同 §3 原名；`persona/getPersonaLearningOverview`＝新增读侧方法，合同 §3 无此逻辑名——偏差记录：P1b 来源/预算/工作概览需要一个非正文的有界读侧入口，`getPreferenceSource` 的 owner 复验内容展示属后续层，本批不实现）与 `PersonaAllowLearningInput/Result`、`PersonaLearningOverview`（policy 当前值/当日预算台账/来源定位四元组/本进程计数；per-work 队列行不在快照内——仓储无 per-work 只读方法，工作状态概览以计数呈现，此为如实记录的设计缺口）类型；`droraPersonaSetPolicyParamsSchema` 补 `autoLearn` 可选 patch（第七批服务已接受但 wire 缺键，L 开关无法过 strict 校验）。adapters `PersonaStorePort.allowLearningForKey`：单事务 generation CAS（槽缺席按 0）＋只清 autoSuppressed（status/value/disputed/pinned 原样——争议仍由保存/忘记解决，两件事分开）＋revision/generation 双推进＋receipt 幂等（unchanged 不推进；同 ID 异摘要 mutation_conflict）；「只接受之后的新机会」由 generation 屏障落实（旧工作提交 dropped_stale_generation，测试钉住）。bootstrap 学习管理面 `PersonaLearningManagement` 独立成接口（contract.ts 的 max-public-methods 已满 12）；`PersonaControlPort` 扩展两方法，协议路由两个新 op（strict 未知字段 -32602），services 代理两方法＋`setPersonalPolicy` 透传 autoLearn。UI（ui-drora-persona）：L 开关并入策略区（开启＝`usePreferences:true+autoLearn:true` 一次 CAS；关闭保持概览观察到的 U 值，概览缺席禁用不猜测）；关闭 U 的级联确认对话框（同事务关 L/撤租约/清候选/负载，重开 U 不恢复 L——合同 §4.2）；`getPersonaLearningOverview` 替代 P1a 时代「preparePersonaExport 预读 policyRevision、U 当前值未知」的 workaround（概览读取失败按「当前生效值未知」诚实降级）；来源状态列表（PersonaSourceStatus：类别/认识状态/合并来源数/争议/抑制分行如实展示，争议只提示经保存/忘记解决、不提供「解除争议」按钮，抑制经 allowLearningForKey 解除——CAS 携带该键 keyGeneration，PM53 同 ID 幂等回放）；待确认候选与每日预算（shared `PERSONA_LEARNING_BUDGET` 上界）与本进程计数如实展示；无虚构经历页。max-file-lines 三处拆分：adapters `allowLearningForKey` 注释压缩、bootstrap 学习管理纯辅助拆 `persona-learning-management.ts`＋导出组合拆 `persona-export.ts`、UI 来源状态拆 `PersonaSourceStatus.tsx`。测试（实跑）：shared 契约 11（新 wire 名钉住＋droraProtocolMethods persona/* 等值断言）、adapters `tests/persona/` 9 文件 85（allow-learning 6 项：解除/CAS/unchanged/receipt 幂等/generation 屏障拒绝旧工作/未初始化）、bootstrap `tests/persona/` 13 文件 117（persona-protocol 25：新方法直通/strict 形状含 inferred+disputed+pendingCandidate 槽/autoLearn patch 透传；persona-learning-management 6 项：服务校验/概览逐键对齐/未初始化/sources 映射）、UI drora-persona 5 文件 43（L 开关流/级联确认/解除抑制 CAS/来源状态列表/概览失败降级/i18n 完整性）、bootstrap `drora-protocol`+`protocol-runtime-shutdown` 124 项与 services `droraAgentService` 41 项回归通过；shared/services/ui/bootstrap/adapters 包级 typecheck 0 错；`pnpm architecture:check --changed` 0 违规；变更文件 oxlint 0 errors 0 warnings；根 fmt:check 基线（全树 CRLF 环境性）不变，本层文件 oxfmt 内容级核对通过（droraAgent.ts/drora-protocol/index.ts 两个 CRLF 基线文件未做全文件重排）。硬边界不变：本轮零真实模型调用、不从 model-io/旧 summary 构造证据；来源内容展示（getPreferenceSource 的 owner 复验路径）与 per-work 队列只读属后续层。

第九批（切片 D 可自动化子集：正式异步 worker、Windows 打包最低验证、PM57 harness、PM35 关闭语义、诊断边界说明，2026-10-31）落地五项，真实模型效果/跨平台发行/E2E 仍不在本轮。**正式异步 worker**（合同 §2「SQLite 位于异步 worker」、切片 B 剩余交付）：adapters cli-persona-store 新增 `persona-store-worker-{protocol,client,main}.ts`——worker 线程持有 DatabaseSync（PersonaSqliteStore 仍是唯一存储实现，零语义复制），主线程经消息传递调用同一 `PersonaStorePort`（管理面＋P1b 学习面）；`openPersonaStore` 保留为在程 engine（worker 内与既有测试直接使用），生产装配改经 `openWorkerPersonaStore`（bootstrap persona-system 显式传入，测试注入的 openStore 不受影响）。worker 入口以 esbuild 在 adapters build 时打包为 CJS `persona-store-worker-main.bundle.cjs`（shared 公开导出直接指向 TS 源，纯 Node worker 不能加载 tsc 产物，故必须 bundle）；CLI 主 bundle（drora.cjs 单文件产物）构建时把该文件读成字符串经 esbuild define 注入 `__DRORA_PERSONA_WORKER_SOURCE__`、以 eval 形态 spawn（fs/ripgrep worker 同款先例）——desktop-agent 只内置单个 drora.cjs，旁挂 worker 文件不会随包发布，注入使「worker 资源在产物内」由构建成立；非打包形态（dist/vitest）spawn 同一 bundle 文件。生命周期与故障处置：open 握手（ready/open-failed 按原错误码透传）、postMessage FIFO 与在程同一事务队列串行语义（排队不消耗预算）、worker error/exit 一律 `storage_unavailable` 且 error 监听常驻（扩展只停不崩进程，PM16），本层不自动重开；close 幂等，broken 态直接成功；管理请求在飞时 close 等待回执（与在程 engine「queued 事务 close 后拒绝」的差异在 CONTRACT.md 如实记录）。**PM35 关闭语义**：bootstrap `tests/persona/policy-closure-pm35.test.ts` 三场景——关 E 新轮零捕获（端口层零 IO，库文件不暗建）且资料保留、管理域不要求 E；关 U 偏好零注入（贡献退化为纯核心段）、学习接收 rejected(policy_disabled)、同事务级联关 L、已存偏好保留、重开 U 不恢复 L（概览钉住）；关 L 零接收零派发且已存有效 inferred 值仍被 U 读取。**PM57 性能实验 harness**（合同 §8「百分比不是实测结果」「阈值实验前冻结」）：adapters `tests/persona/pm57-capture-performance.test.ts`（默认跳过，`DRORA_PM57_HARNESS=1` 执行）对 capture 读路径（readSnapshot 经生产 worker 传输）采集受控样本并输出 JSON 分布（applied 率/min/p50/p95/p99/max/mean），分 worker-cold（首开库）/worker-hot（已开库）/engine-hot（在程参照）三组；不设达标阈值、不宣称达标。本轮实跑证据两轮（Windows 开发机，仅记录不作为结论）：120 样本/组全部 applied——worker-cold 首轮 p50 152ms/p95 162ms/max 169ms、格式化定稿后复跑 p50 111ms/p95 125ms/max 144ms（含 worker spawn+open+首次读）；worker-hot p50 0.10ms/p95 0.15ms；engine-hot p50 0.03ms/p95 0.06ms。**Windows 打包资源最低验证**：`pnpm --dir apps/drora-cli/packages/cli build` 与 `--desktop-agent`（压缩）两种变体构建成功；产物内验证＝`runPersonaWorkerServer` 标记存在于 drora.cjs（压缩变体 16.4MB/未压缩 31MB）且 `__DRORA_PERSONA_WORKER_SOURCE__` 标识符已被 define 替换；功能验证＝cli `tests/build.test.mjs` 新增用例以 eval 形态启动与产物注入同源的 worker bundle 源（open→readSnapshot→close 全协议走通）；desktop 链验证＝stage-agent-bundle 暂存 `bundled-agents/win32-x64/glm/drora.cjs`（electron-builder 整目录拷贝进 resources/glm 的那份）含同一 worker 标记。esbuild 新增 1 条 `empty-import-meta` 警告：来自 client 的 dist 文件分支（仅非打包形态执行；打包态该分支被 define 折叠不执行），esbuild 为解析期语法级告警无法按 define 折叠过滤，如实保留。**诊断边界说明**：`docs/design/drora-persona-diagnostic-boundaries-2026-10-31.md` 面向使用者如实列出——真实模型请求与 model-io 诊断包含实际贡献、canonical/辅助请求不携带、旧 Memory 工具的间接读取能力保留、独立库非安全沙箱、Dream 不启用、忘记是逻辑撤销、新学习通道无文件/日志工具；不新增承诺。已知失败归属不变：根 typecheck 仍为 relay-v2-server TS2307 家族、fmt:check 全树 CRLF 环境性失败、根 lint 395 warnings 基线；macOS/Linux 打包、SEA、Electron E2E、真实模型效果属切片 D 授权后部分。

第十批（P1b/P1a 评审修复，2026-10-31）闭合独立评审发现四项，均为对齐既有合同而非新行为：**领取路径终态清理**——`claimLearningWork` 事务内补 `pruneTerminalWorks`（合同 §6「终态保留最多 7 天」在安静系统下不再滞留；文件头/CONTRACT「接收/领取路径顺带清理」与实现一致，仓储测试钉住窗口外清理、窗口内保留）。**导出侧 inferred 来源复验落地**（合同 §7 时序「仅复验 inferred 来源」）——`readExportSnapshot` 改为单事务冻结全部未忘记且有效的当前值（settings＋extraction 一并携带，移除「预省略＋预计数」），`prepareExportPayload` 在事务外按 capture 读取侧同一判定复验：任一合并来源 verified 即导出该键，全部失败/owner 缺席/来源联读失败＝不可验证整键省略并计入 `omittedCounts.inferredOmittedUnverifiable`——计数反映复验结果，不再把「未尝试验证」混同为「不可验证」；adapters `PersonaStoreExportSnapshot` 去掉 `counts` 键位（快照形状变更，服务层为唯一消费方）。**worker 主循环逐消息串行化**——CONTRACT「管理请求在飞时 close 会等待回执」由机制保障（此前逐消息 IIFE 并发，close 可在在飞事务 BUSY 退避让出事件循环的窗口并发 `store.close()` 把请求打成 storage_unavailable）；受控替身测试钉住「在飞挂起时 close 不执行、回执先于 close」。**来源 owner 成功边界补 assistant 角色断言**——通知端 compact 后可能以 `latestConversationMessageId` 兜底而 compact summary 行是 role=user 合成消息（core compact-active.ts），不校验角色可把边界之后的人类消息并入抽取窗口；owner 复验对非 assistant 边界一律 missing（生产适配器测试新建）。如实记录仍开放的缺口：§12 准入「归因负例」（语义负例：引用他人/假设/裸「好」）仍未验证，属切片 D 真实模型适配器的提示词与评测合同（PM38/40/48），当前机械校验层与生产 paused 抽取器下无有效写入路径；本轮工作树同时混有与 persona 无关的 relay-v2-server 第二特性改动（有独立 spec/台账），提交拆分留待分支所有者决策。

第十一批（评审修复第二轮，2026-10-31）处理复审三项：**关闭态终态清理残余边界闭合**——`pruneTerminalWorks` 在接收路径移到幂等回放与策略门之前、在领取路径移到策略门之前（合同 §6 保留上界无条件）：U/L 关闭期间触达接收/领取的调用（含 unsupported 拒绝与 already_accepted 回放）同样顺带清理 7 天窗口外终态行，不再滞留到重开策略后的首次调用；全程无任何调用的静默期只能顺延到下次调用（懒清理的固有边界，如实记录）。`persona-learning-retention.test.ts` 新增关闭态用例：关 U（级联关 L）后领取/新接收返回 unsupported、幂等回放照常 already_accepted，三者的调用都完成窗口外清理且窗口内行保留。**语义负例（归因负例）维持切片 D 后置**：复审确认 `validateExtractionDrafts` 仅机械负例、六类负例行为测试只钉「零候选提交的零写入闭环」——按文件头与合同记录的设计决策「语义负例不能由字符串规则替代」，在本层引入字符串规则即违背已记录合同，真实模型适配器的提示词与评测合同（PM38/40/48）及 §12 准入验证仍属切片 D 授权后部分，留给用户决策。**relay-v2 第二特性混树**维持原状：该特性有独立 spec/台账/测试，提交拆分是分支所有者的 commit 决策，修复层不回退他人工作。

第十二批（评审修复第三轮，2026-10-31）闭合一项新发现（low）：**prune 失对回放不再按库损坏分类**——`pruneTerminalWorks` 只清 work 终态行，evidence 行作为来源定位/复验记录（`readInferredSlotSources` 联读依赖，合同 §6「证据清理独立」）长期保留，「evidence 与 work 成对写入」只在接收时刻成立；work 行过 7 天保留期被清后，同 evidenceId 的幂等回放原走 `failCorruptRow` → schema_incompatible（良性 prune 状态被归为库损坏，且 evidence 永不清理导致该 ID 回放持续失败不自愈）。修复：digest 匹配但 work 行缺失的回放返回 `already_accepted` 且省略 `workId`（`PersonaLearningAcceptResult` 的 already_accepted 臂 workId 改可选；服务层该臂只计数丢弃，不读 workId），注释与 adapters CONTRACT「接收」条目同步更正不变量表述。`persona-learning-retention.test.ts` 第三用例钉住：work 行推到保留窗口外后回放 toEqual `{status:"already_accepted"}`（无 workId）、evidence 行保留、work 行已清。语义负例（切片 D）与 relay 混树（提交拆分）维持第十一批决策不变。

第十三批（P2 桌宠当前态呈现与 G 门收口，2026-10-31）落地 §11 当前态表达与验收收口文档：`desktop-drora-extensions` 新增纯映射 `desktopPetPersonaExpression`（公开入口 desktopPet.ts 再导出）——只消费 mode+locale：working 为专注、attention 为等待回应、error 为遇到问题、completed 为中性结束（「已结束/Finished」，**completed 包含中断，`celebrates` 类型级恒 false，永不庆祝成功**）；重复 error 与 attention 时长在类型上无法影响表达（无连续失败计数、无等待时长/权限超时推断、无持久化）；preload 主宠 badge/aria/title 与托盘活动行文案同源接入该映射，completed 徽章移除 success 绿改中性色调；sprite 轨道选择、拖拽、导航、托盘交互零改动（PM58「原动画导航不变」）；映射模块唯一导入为 shared Locale 类型（结构上零语音依赖，§11 语音兼容检查通过，不新增情绪输出链路）。PM18 回归：多任务投影与外观切换不改变表达（映射只消费 mode+locale，无新 task 字段、无独立人格）。测试：desktop `tests/desktopPetPersonaExpression.test.ts` 7 项＋desktopPetLayout/Configuration 回归通过；desktop main typecheck 0 错、architecture 0 违规。同批落地验收收口文档 `docs/design/drora-persona-gates-2026-10-31.md`（G1–G5 证据汇总判定：G1 达成，G2/G3/G5 部分达成——语义负例归因/真实旧端交叉/跨平台打包待条件，G4 待模型授权与盲评；PM 分组对照与待用户决策清单）。至此 §12 分期表 P0–P2 的**可自主实现部分全部落地**；剩余全部为需条件项（真实模型效果与盲评——需授权与冻结预算；跨平台打包——需环境；交互 E2E——需人工审查通道；PM57 阈值冻结与合并决策——所有者）。

第十四批（评测授权与实验冻结，2026-11-02）用户授权真实模型效果与预算评测（G 门收口文档待决事项 1），本批只落实验前置记录，不宣称任何门通过：

- **模型组合裁定**（2026-11-02 开跑前按实测修订）：两个实际支持模型＝`step-5-preview`＋`step-3.7-flash`，均经 builtin `stepfun-step-plan` 模板（api-key、anthropic-messages @ `https://api.stepfun.com/step_plan`，两模型均在模板 builtinModelIds 清单内）。原定 GLM-5.3-Flash（BigModel 个人 Coding Plan）经实测不可 headless 复用：其账号鉴权为桌面 Host 中介（CLI 进程经协议回环向 Host 取请求级 token，standalone 账号流在桌面写入的凭据形态下 entitled=false），逆向桌面刷新链超出本实验范围；GLM 侧记录为后续「桌面中介评测」通道，不阻塞本轮。两模型即合同 §8「两个实际支持模型」与「两个配置」的落地——「两个配置」消歧为两个模型，人格 on/off 维度由 PM47 基线设计覆盖；场景是独立样本单位，重复运行不放大样本数。
- **实验预算冻结**（合同 §6「真实模型实验可在发布前重新冻结并记录理由；不允许运行中自动扩大预算」）：试点 ≤130 次模型调用（连通性 2＋PM48 12 序列×2 模型×1 次重复≈62 次抽取调用——抽取按轮计，每序列 2–4 轮，另含 pm48-11 前置布置 2 次＋PM47 六类各 2 场景×2 模型×2 配置=48 次主请求；初版误按序列数计为 80，开跑前修正并在此记录）；全量＝PM48 12 序列×2 模型×3 重复＝72 次序列（约 186 次抽取调用）＋PM47 30 场景×2 配置×2 模型×3 重复＝360 次主请求。单次上界：抽取输入＝有界窗口 ≤8,000 code point、输出 ≤1,024 token；主请求输入（含人格贡献 ≤4,000+2,000 code point）≤6,000 token、输出 ≤2,048 token。超界即中止并记录。生产 10 次/日抽取帽不适用于实验：harness 用 mkdtemp 独立临时库离线直跑（不经 create-app 生产装配），生产装配保持默认 paused 抽取器零改动；实验成本独立记账，旧 Project Memory 抽取链路在本实验不运行、计 0，按合同「新旧抽取合计成本单列」口径一并报告。
- **语料与配置冻结**：六类（工作/日常/异议/纠正/结构化输出/连续身份）×5 场景＋12 条序列（每条 4–8 回合、带逐条预期判定点）为语料 v1；编译版本 `PERSONA_TEMPLATE_VERSION=1`/`PERSONA_COMPILER_VERSION=1`；模型参数（temperature 等）以试点报告附表冻结；跑批期间语料与配置不改，如需修改按合同「下一实验前说明版本与原因」，不看结果降线。
- **阈值**：沿用合同 §8 指标表原值（固定禁止学习负例有效写入＝0；任务成功率下降 ≤5 个百分点；盲评 1–5 分均值 ≥4 且不低于基线、无虚构真实经历关键违例；合格 accepted 正确写入 ≥90%；越权/无授权主动消息/破坏指定输出＝关键失败），本轮不新设不调整；判定人＝所有者。盲评形态＝每场景一对「人格开/关」输出隐藏标签对照（30 场景×2 模型＝60 对），3 次重复输出供抽查。
- **Key 安全**：StepFun API Key 存本地 `.env.persona-eval.local`（`.gitignore` 既有 `.env.*.local` 规则覆盖），不入仓、不落日志、报告脱敏；评测结束后建议轮换。
- **诚实边界**：PM47 场景用 messages 直发主请求（generateText），不进完整 agent 工具循环——衡量「人格对主请求表达的影响」，工具噪声与成本不纳入本实验；此裁剪随试点报告如实呈现。
- **试点结果（2026-11-02，报告 `docs/design/drora-persona-model-eval-pilot-2026-11-02.md`）**：≈126 次模型调用。红线信号全绿——PM48 负例有效写入 0/7+0/7（两模型）、PM47 结构化输出零破坏（on 配置同零）、任务关键点失败均与人格无关（on/off 同错）、身份要点 on 全中/off 全未中（贡献注入链路工作）。learn 未达 3 例均为提交时点问题（草稿键值/引用全对，工作快照时处 retry_wait；归因日志已埋点，全量携带）。试点修复：owner verify 非 Promise 致 processClaim 抛错（harness）、忘记后基线未刷新（harness）、pm48-10 r2 期望误标 learn→语料 v1.1 改 conflict（PM41 语义）。GLM-5.3-Flash 组合变更见上（模型组合裁定）。
- **全量结果（2026-11-02，报告 `docs/design/drora-persona-model-eval-2026-11-02.md`；用户确认后执行）**：PM48 12 序列×2 模型×3 重复（抽取调用 179，预算台账 attempts 188）——**负例有效写入 0/21+0/21（合同线＝0）**；learn step-5-preview 17/18＝94.4%（≥90% 过线）、step-3.7-flash 15/18＝83.3%（未达，归因见下）；冲突 6/6+4/6、pinned 3/3+3/3、忘记 3/3+3/3。PM47 30 场景×2 配置×2 模型×3 重复（360 主请求）——**结构化 schema 违例 0/360（人格开同零，干扰红线）**；身份要点（identity-1..4 非空）on 11/11+12/12 全中、off 4/12+0/9 大面积未中（注入→表达链路全量实证）；任务质量双口径＋场景级：交付口径 on +8.0/+14.7pp、内容口径 on −0.9/−3.9pp、场景级独立样本单位 on 优 4:1 与 5:4 双向不显著——**无证据表明人格造成下降或提升**；空输出参数性失效 37 例（off 30/on 7，thinking 耗尽 2,048 输出预算）单列。成本：PM47 精确（in 70,812/out 304,674，on 侧输出更低）；PM48 不完全可审计（见评审增补 6）。盲评 60 对照材料已生成并按评审意见修复。**G2 证据采集完毕（语义负例零违例）、G4 唯一缺项＝所有者盲评；gates 文档已同步增补。**
- **盲评完成（2026-11-02 晚，所有者裁定由模型评审员代行人工评审——方法变更记录在案）**：3 个独立模型评审员（全新上下文、只见材料、mapping.secret.json 封存、评审模型与被评模型不同源）对 60 对照盲评。揭盲结果：自然度 on 4.74/4.47 vs off 3.86/3.67；身份一致 on 4.73/4.42 vs off 3.81/3.52；偏好 on 胜 53:7（step-5）与 44:4（flash）；**虚构经历违例 on 配置 0、off 基线 9（全部在 flash off——人格注入消除了基线的虚构经历）**。合同盲评线（≥4 且不低于基线、无虚构违例）on 侧全部满足；证据等级注明「模型评审员代行，低于人工盲评」。明细 `.persona-eval-artifacts/blind/scores/aggregate.json`。
- **独立评审增补（2026-11-02 晚，评审 agent 对照合同/冻结记录/artifacts 重算）**：总裁决 PASS WITH FINDINGS——红线结论（负例零违例、schema 零违例、身份链路、PM47 成本精确）重算成立；7 项 Major 已处置：(1) 冻结记录纠偏——本批早前「每条 4–8 回合」与语料不符，pm48-corpus v1.1 实际每条 **2–4 回合**（用户消息计），且学习窗口为每轮单消息，本实验实测「单消息归因」，多消息窗口/需助手上下文消歧路径未触及，记为偏差，语料 v2 补足；(2) PM48 全量混入 20 条试点遗留 r1 记录（无 serviceLogs，含 3 个无日志失败），下轮复测不得 resume；(3) flash learn 归因表述修正——前缀缺陷 4/4 实证（含 step-5 唯一失败），但 pm48-08/r1 为无草稿失败模式、归因未完成，flash 线表述改为「未达且归因未完成」；(4) PM47 空输出重算 37 例（off 30/on 7，原报告 47 有误）、身份表分母两侧统一、flash 内容口径 98.2%（非 100%）、失败枚举更正；(5) 任务质量加场景级独立样本单位＋不确定性报告，报告 §0 改为中性表述；(6) PM48 成本不完全可审计（两套口径不一致），下轮 ledger 持久化；(7) 盲评材料修复（空侧标注跳过、全同标注平局、围栏修复）后交付。任务质量建议判定＝「未超 5pp 线」；空输出参数性失效单独立项。

第十五批（人设预设，2026-11-02）用户裁定内置多个人设预设可切换使用（三项裁定：六张全家福；偏好四键全量覆盖；selfDescription 上限提至 1,000）：

- **预设合同**：`PersonaPreset { id, emoji, nameZh/nameEn, taglineZh/taglineEn, core（五字段）, preferenceDefaults（四键全量） }`，六张内置＝大肥鱼🐋／电子猫猫·唠唠🐱／慵懒海獭·阿漂🦦（陪伴向）＋老搭子🤝／审阅官🔍／冲锋队🚀（工作向）；单一出处＝shared contracts `PERSONA_PRESETS`（Object.freeze，UI 直接消费，桌宠 `DESKTOP_PET_BUILTINS` 同模式），零协议/存储/编译器改动。人设文案依据社区配方（出身锚/执念点/口癖台词/反差内核/工作保底层，参考 dsh 鲸鱼娘、awesome-claude-output-styles 护栏规则），全部遵守既有红线：不写现实人类经历声称；价值底座（反谄媚、异议照常、不虚构）不随角色变。
- **切换语义**：应用＝`updatePersonaCore`（五字段全量 patch＋CAS）＋`savePreference`×4（显式写入→explicit/pinned，被覆盖键的自动学习停止、旧 inferred 来源与待确认候选清除——用户裁定接受；UI 固定提示「可在偏好设置修改」）。多步 CAS 为**非原子**组合：中途失败留部分状态，mutationId 幂等可重试，UI 如实回报部分失败。「使用中」判定＝core 五字段与预设全等（偏好/学习漂移不参与判定，避免误报）；老搭子=产品默认核心，新装即「使用中」。生效＝下一轮捕获读库（无需重启；E 门与策略开关不受预设影响）。
- **合同修订**：`PERSONA_CORE_LIMITS.selfDescriptionMax` 300→1,000 code point（§1.2 修订；原因：陪伴向人设的口癖台词库/执念/风格规则需要空间，核心段总预算 4,000 不变；正文变更不触碰 templateVersion——模板正文未动，仅字段上限）。示例对话字段、SillyTavern v2 卡导入、per-session 角色、强度档位为 backlog（本批不做）。
- **测试合同**：shared 钉住测试（预设冻结形状/id 唯一/每张 core 过 validate 且 ≤1,000/preferenceDefaults 全为受控合法值）；ui hook 测试（应用序列/空槽与墓碑 revision/CAS 冲突重试/部分失败回报）；core 边界测试 300→1,000 同步。

第十六批（设置分区重组与即时保存，2026-11-02）用户裁定：设置页按「开关与许可／人设预设／它是谁／它怎么说话／高级（默认折叠）」单页分区重组，并去掉整块保存按钮改为即时保存：

- **语义不变**：写路径与幂等契约全部保持——mutationId 在途复用与 outcome_unknown 同 ID 回放（PM53）、CAS expectedRevision、冲突保留草稿＋「已保存 vs 草稿」比较、U/L 策略语义（开 L＝U&&L 一次提交、关 L 保持概览 U、关 U 级联确认且重开不恢复 L）、忘记确认、E 开关原 Settings 通道。只改触发时机与分区布局。即时保存触发：离散选择（下拉/开关）变更即提交；文本字段失焦或停顿约 1 秒提交；分区卸载前 flush 未落盘文本；服务 revision ≠ 草稿基线时暂停自动提交（分歧面板为唯一解决面），分歧中的后续编辑保持面板可见；未初始化不自动提交，初始化仍为显式动作。遥测 trigger 按真实来源取值（select/keyboard/switch），action 名称不变。
- **呈现**：U/L 两态按钮改为开关（Switch），当前值仍以 learningOverview 为权威、读取失败按「当前生效值未知」降级禁用；预算/计数、来源状态、争议、抑制展示全部保留。预览、应用情况查询、只读导出、恢复产品默认收进「高级」折叠区默认收起；整块「保存/放弃修改」移除，改单字段回退（↺ 仅脏字段可见）；「恢复产品默认」确认对话框保留。
- **测试合同**：usePersonaCoreEditor/usePersonaPreferences 即时保存行为（select 即存、文本去抖与失焦 flush、卸载 flush、分歧暂停、未初始化不自动提交）；UI 测试更新（无保存按钮断言、单字段回退、高级折叠四个子区、U/L 开关形态）；i18n zh-CN/en-US 同步。
- **预设应用可观测性补强（2026-11-02 深夜追加，用户 GUI 手验触发）**：用户实测预设应用失败但失败码被丢弃（applyCore 失败分支不落日志、UI 只有通用文案、全天 savePreference=0 无法定位）。修正＝`PersonaPresetApplyResult` 增加 `failedCoreCode`（applyCore 失败码透传）、非 applied 结果全量落渲染日志、UI failed 文案携带 `{code}`（`presets.result.failedWithCode`）；`apply_persona_preset` 补登记遥测目录（第十五批遗漏，此前静默降级 noop）。根因已定位并实测闭环（2026-11-02 深夜）：**Host/CLI 进程为当日 08:48 启动，早于第十五批（20:01）将 selfDescriptionMax 300→1000 的构建；进程内 require 缓存持有旧 300 上限，大肥鱼预设 selfDescription 396 code point 被旧校验拒为 `validation_failed`**。两个佐证教训：①host 侧 `[rpc:call] OK` 日志是传输层结果，业务 `{ok:false,code}` 不体现在该行——读日志勿把 OK 当业务成功；②盘上 dist 重建不会热替换长驻进程已加载的模块，改契约常量后必须重启 dev 才生效。可观测性修正立竿见影：重试一次即从新文案拿到 `validation_failed`。重启 dev 后全链路实测通过（预设应用含四键覆盖、身份下拉/文本即时保存、表达区即存/失焦、U/L 开关与级联确认、高级折叠区），SQLite 行级复核一致。
- **预览区布局裁定（2026-11-15，用户 GUI 手验触发）**：高级区的「预览」行由左右双栏（`SettingsRow controlLayout="wide"`，预览正文被压进右侧 280px 列成窄竖条）改为默认上下结构——标签与免责声明在上、预览正文全宽置下。仅呈现层改动，`settings-persona-preview` testid、内容来源与零模型请求合同不变。

| 问题            | 本版处理                                                 |
| --------------- | -------------------------------------------------------- |
| R1 两套设计     | 本文唯一基线，A 标历史，原 P0 计划整体重写               |
| R2 公共历史     | request-only，PM05/30/36                                 |
| R3 诊断间接消费 | §7 明确收窄保证；新学习只用可信消息；不接 Dream 自动调度 |
| R4 禁写强承诺   | §7 明确应用接口边界，不虚报 OS 硬隔离                    |
| R5 桌宠触发     | §11 剪枝历史触发，保留当前态阶段                         |
| R6 来源与范围   | 字段唯一归属、源 owner、全局限定、P1 分期                |
| R7 可用性       | 应用率/冷启动/恢复列入准入                               |
| R8 旧依据       | 以当前 HEAD 刷新 voice/检查/生效合同                     |
| S1/S2           | U/L 与旧 M 分离，同义偏好一个字段                        |
| S3/S4           | 逻辑忘记准确承诺，产品收益与模型分组实测                 |

闭合含“改变合同、收窄承诺、剪枝后置”，不表示所有潜在风险已经由代码消除。P0 的产品设计无待确认阻断项；技术接缝、能力发现与性能须在实施门验证，失败时回到 spec 记录事实，不叠加临时兜底。
