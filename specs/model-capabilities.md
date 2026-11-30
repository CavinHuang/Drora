# Drora 模型能力档案与模型设置页收敛 Spec

> **已退役（2026-11-30，分歧台账 89）**：用户裁定「模型能力和供应商这部分也先对齐官方的实现，把我们新增的图像生成、语音生成都先撤掉。先保持完整的和官方的一致」。官方开源树（a4b444514）与 4.0.0 发行包都没有图像生成功能；本规格登记的模型能力档案（`~/.drora/v2/model_capabilities.json`）、设置页「模型能力」分组与 agent 内置文生图工具已整体从 main 删除，模型设置页回到官方形态。下文只作历史记录，不再描述现行行为；语音部分此前已随台账 83 撤销。

> **2026-11-29 裁定（分歧台账 83）**：档案里的 `asr`、`tts` 两个用途随语音自研实现一并撤销（用途只剩「图像生成」）；下文涉及语音识别与合成条目、供应商注册表、语音凭据迁移的段落保留为设计记录，不再描述现行行为。

- 日期：2026-11-04
- 状态：**已实施并收口**（2026-11-04 同日批次一至三施工完成、逐批合规审查均「通过」、独立评审 mustFix 0；批次四勾验完成）。MC-1..MC-8、MC-10 自动化测试面全绿；MC-9 与 MC-5/MC-10 的浏览器/真机验收面待人工执行。终局门禁 typecheck / lint / architecture:check / test:drora 通过；fmt:check 与 CLI typecheck/build 未过（既有基线与并行工作所致，详见 §11 实施记录）。
- 输入材料：2026-11-03/04 四轮只读调查（模型设置页现状、Jev/System One 链路、embedding/语音/画图配置盘点、CLI 工具注册与凭据通道先例）+ 2026-11-04 三项用户裁定。
- 证据约定：文中 `path:line` 为 2026-11-03/04 调查在本仓检出源码上实际读取所得；行号随实现漂移以符号名为准。

## 0. 用户裁定（2026-11-04，冻结）

| #   | 裁定              | 内容                                                                                                                                                   |
| --- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D-1 | 收敛深度 = 方案 C | UI 聚合 + 自研「模型能力档案」数据层；**官方 provider 体系（packages/provider、provider-node、drora-builtin.json、CDN 同步）零改动**，上游同步零分歧面 |
| D-2 | 原分区完全合并    | Jev 开关、语义检索开关、语音引擎选择**也**搬进模型设置页；knowledge 分区整体消失；voice 分区瘦身为纯行为偏好                                           |
| D-3 | 画图完整链路      | 档案 + UI + agent 内置文生图工具，本次一次做完                                                                                                         |

执行口径澄清（依 D-2 原意）：「完全合并」针对**模型/端点/凭据配置与引擎档**。语音分区的纯行为偏好（播报开关、语速 `voiceAnnouncementRate`、播报语言、系统音色、听写语言、入口显隐、persona 显示、工具简报、隐私披露确认）不是模型配置，留在语音分区；塞进模型设置页属于产品错误归类。

## 1. 背景与问题

五类模型配置现状（调查实证）：

| 配置                   | 当前 UI                             | 存储                                                                                                  | 协议                                                            | 生效时机                         |
| ---------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------- |
| 聊天模型               | 模型设置分区 `ModelProviderSection` | `~/.drora/v2/provider_config.json`（apiKey 明文）                                                     | anthropic-messages / openai-chat-completions / openai-responses | agent 子进程 env 注入，新会话    |
| System One（Jev 评分） | 知识问答分区                        | AppSettings `knowledgeJev*` 7 键 + `credentials.json` 3 加密键                                        | `POST {baseURL}/v1/systemone`（openrouter `/decisions`）        | 每 stage 解析 + 签名清缓存，即时 |
| Embedding              | 知识问答分区（开关+下载状态面）     | `knowledgeSemanticEnabled`；模型=本地资产 `~/.drora/knowledge/models/bge-small-zh-v1.5`               | 本地 ONNX（onnxruntime-node）                                   | 端口热切换                       |
| 语音 ASR/TTS           | 语音分区                            | AppSettings `voice*`（15 键，`packages/shared/src/contracts/voice.ts:20-43`）+ `voice:vendor:api-key` | OpenAI 兼容 `/audio/transcriptions`、`/audio/speech`            | 渲染进程适配器，即时             |
| 图像生成               | **不存在**                          | —                                                                                                     | （本次新增，OpenAI images 兼容）                                | —                                |

问题：入口分散（四个分区）、同一供应商凭据多处重复输入（openrouter key 在聊天 provider 与 Jev 各一份）、凭据安全语义不一致（provider 明文 vs 其他加密）、图像生成无落点（`create-pet` 技能目前明确依赖「用户自备图像生成工具」并在缺席时报告能力缺失）。

## 2. 冻结决策总览

| #   | 决策                                                                                                                                                                                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F-1 | 新建自研「模型能力档案」：单一文件 `~/.drora/v2/model_capabilities.json` + 凭据统一走 `ICredentialService`（加密）。唯一所有者 = services 层新档案服务                                               |
| F-2 | 官方 provider schema、`provider_config.json`、`drora-builtin.json`、provisioning 面零改动；模型能力档案是纯自研叠加                                                                                  |
| F-3 | 契约单一出处：`packages/shared/src/contracts/modelCapabilities.ts`（purpose 常量、档案 schema、凭据键、迁移映射）                                                                                    |
| F-4 | 功能开关（Jev 开关、语义开关、ASR/TTS 引擎选择）随端点配置一并进档案条目；语音行为偏好留 AppSettings（见 §0 澄清）                                                                                   |
| F-5 | 图像生成 = agent 内置工具 `generate_image`（VaultSearch 同构：CLI 工具壳 → 反向 RPC → **Host 出站**，凭据零出 Host）                                                                                 |
| F-6 | 图像生成协议 = OpenAI images 兼容：`POST {baseUrl}/images/generations`，baseUrl 含版本段（如 `https://open.bigmodel.cn/api/paas/v4`、`https://api.openai.com/v1`），与 voice 厂商档 baseUrl 语义一致 |
| F-7 | 旧键一次性迁移（AppSettings 14 键删除 + 凭据 5 键迁移），迁移后旧键清理，不做降级兼容（桌面整包单向发版）                                                                                            |
| F-8 | 不做清单：provider 用途维度（方案 A）、provider apiKey 明文改造（独立议题，见 OQ-4）、远程 embedding 端点实现（schema 预留 fail-closed）、图像 edit/variation、n>1 批量生成、画图测试连接（见 OQ-2） |

## 3. 契约与数据模型

### 3.1 `packages/shared/src/contracts/modelCapabilities.ts`（新，契约键单一出处）

```ts
/** 档案持久化文件名（存 getAppConfigDir() = ~/.drora/v2/）。 */
export const MODEL_CAPABILITIES_FILE_NAME = "model_capabilities.json";

/** purpose 枚举（条目固定五类，顺序即 UI 呈现顺序）。 */
export const MODEL_CAPABILITY_PURPOSES = [
  "decision-jev", // 知识评分（System One 线协议）
  "embedding", // 语义嵌入（V1 仅本地形态）
  "asr", // 语音识别
  "tts", // 语音合成
  "image-generation", // 图像生成（本次新增）
] as const;

/** 凭据键。decision-jev 按 providerKind 分键（迁自此前三键并存语义，
 *  切换供应商不丢 key）；asr/tts 各自独立（迁自单键双写）。 */
export const modelCapabilityCredentialKey = {
  decisionJev: (providerKind: KnowledgeJevProvider) =>
    `model-capabilities:decision-jev:${providerKind}:api-key`,
  asr: "model-capabilities:asr:api-key",
  tts: "model-capabilities:tts:api-key",
  imageGeneration: "model-capabilities:image-generation:api-key",
} as const;
```

`KNOWLEDGE_JEV_PROVIDERS`（`packages/shared/src/knowledge-jev.ts:23`）迁移并入本契约；原 `KNOWLEDGE_JEV_*_CREDENTIAL_KEY` 三常量删除，改名前全链 grep 生产与消费（AGENTS.md 契约键规则）。

### 3.2 档案 schema（zod，shared 定义、services 持久化时校验）

```ts
modelCapabilitiesFileSchema = z.object({
  schemaVersion: z.literal(1),
  capabilities: z.object({
    "decision-jev": z.object({
      enabled: z.boolean().default(false),
      providerKind: z.enum(["typesafe", "openrouter", "ai-gateway"]).catch("typesafe"),
      // 三供应商共用一对可选字段；解析时按 providerKind 取（与现 jevAssembly 语义一致）：
      // typesafe: baseUrl（空=官方默认 https://api.typesafe.ai）
      // openrouter / ai-gateway: baseUrl（空=内置默认）+ modelId 必填
      baseUrl: z.string().default(""),
      modelId: z.string().default(""),
    }),
    embedding: z.object({
      enabled: z.boolean().default(false),
      mode: z.literal("local"), // "remote" 为 schema 预留，V1 解析器 fail-closed 拒绝
      localModelId: z.literal("local-bge-small-zh-v1.5-int8"),
    }),
    asr: z.object({
      engine: z.enum(["webSpeech", "remote"]).default("webSpeech"),
      baseUrl: z.string().default(""), // engine=remote 时必填（https 强制，localhost 例外，照 voiceVendorBaseUrl 校验）
      modelId: z.string().default(""),
    }),
    tts: z.object({
      engine: z.enum(["system", "cloud"]).default("system"),
      baseUrl: z.string().default(""),
      modelId: z.string().default(""),
      voice: z.string().default(""),
    }),
    "image-generation": z.object({
      enabled: z.boolean().default(false),
      baseUrl: z.string().default(""), // enabled=true 时必填（https 强制）
      modelId: z.string().default(""), // enabled=true 时必填（如 cogview-4-flash、dall-e-3）
    }),
  }),
});
```

非敏感字段（baseUrl、modelId、engine、enabled）进档案文件明文；apiKey 一律不进档案文件，只在 credentialService。

### 3.3 旧键迁移映射（一次性，F-7）

| 旧位置                                                                                                          | 新位置                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `knowledgeJevEnabled`                                                                                           | `capabilities["decision-jev"].enabled`                                                                                     |
| `knowledgeJevProvider`                                                                                          | `.providerKind`                                                                                                            |
| `knowledgeJevBaseUrl`                                                                                           | `.baseUrl`（typesafe 激活时）                                                                                              |
| `knowledgeJevOpenrouterBaseUrl` / `knowledgeJevAiGatewayBaseUrl`                                                | `.baseUrl`（对应激活时）                                                                                                   |
| `knowledgeJevOpenrouterModel` / `knowledgeJevAiGatewayModel`                                                    | `.modelId`（对应激活时）                                                                                                   |
| `knowledgeSemanticEnabled`                                                                                      | `capabilities.embedding.enabled`                                                                                           |
| `voiceAsrEngine`                                                                                                | `capabilities.asr.engine`                                                                                                  |
| `voiceVendorBaseUrl`                                                                                            | `capabilities.asr.baseUrl` **与** `capabilities.tts.baseUrl`（双写同值；此后两腿独立演化——原共用约束解除，属有意语义改进） |
| `voiceAsrVendorModel`                                                                                           | `capabilities.asr.modelId`                                                                                                 |
| `voiceTtsEngine`                                                                                                | `capabilities.tts.engine`                                                                                                  |
| `voiceTtsVendorModel`                                                                                           | `capabilities.tts.modelId`                                                                                                 |
| `voiceTtsVendorVoice`                                                                                           | `capabilities.tts.voice`                                                                                                   |
| 凭据 `knowledge-jev:typesafe-api-key` / `knowledge-jev:openrouter-api-key` / `knowledge-jev:ai-gateway-api-key` | `model-capabilities:decision-jev:{kind}:api-key` 三键一一对应迁移                                                          |
| 凭据 `voice:vendor:api-key`                                                                                     | `model-capabilities:asr:api-key` 与 `model-capabilities:tts:api-key` 双写同值                                              |

迁移规则：档案服务首次初始化时执行；写 `migratedFromLegacySettings: true` 标记（档案文件内字段）后旧 AppSettings 键与旧凭据键删除；迁移幂等（标记已存在即跳过）；迁移解析异常按「旧值缺失」处理，不阻断（fail-closed 到各能力默认关闭态）。

实现口径（批次二落地补充）：

- **迁移源读原始 setting.json**：批次二把 14 键从 appSettings schema 删除后，`settingService.get()` 的 z.object 解析会 strip 掉文件里的旧键——迁移源改为读原始文件（`readRawLegacyAppSettings`，settingService 模块内同一路径解析规则的单一出处导出；经档案服务 deps 注入、缺省用该导出，测试可隔离）。运行时读路径仍只经 `settingService.get()`。
- **旧键物理清理 = 空补丁整写一次**：patch schema 同样 strip 未知键，「按键传 undefined」不再可达；清理改为 `settingService.update({})`——写锁内以 appSettingsSchema 重解析当前值（strip 掉旧键）后原子写回，setting.json 中旧键随即物理消失。删除仍以标记落盘成功为前提（顺序不变式不变）。
- **persona 云音色双存储**（§5.2）：persona 点选 builtin 的物化写从「appSettings 五键」改为成对写——appSettings 四行为键（voicePersonaId/voiceAnnouncementVoice/voiceAnnouncementRate/voiceAnnouncementLang）+ 档案 `tts.voice`（`buildVoicePersonaCapabilityPatch`）；显示派生判定同步读两存储（`resolveVoicePersonaSelection(settings, ttsVendorVoice)`）。

**AppSettings 删除键清单（14 键）**：`knowledgeJevEnabled`、`knowledgeJevProvider`、`knowledgeJevBaseUrl`、`knowledgeJevOpenrouterModel`、`knowledgeJevOpenrouterBaseUrl`、`knowledgeJevAiGatewayModel`、`knowledgeJevAiGatewayBaseUrl`、`knowledgeSemanticEnabled`、`voiceAsrEngine`、`voiceVendorBaseUrl`、`voiceAsrVendorModel`、`voiceTtsEngine`、`voiceTtsVendorModel`、`voiceTtsVendorVoice`。`validationAppSettings.ts` schema 与 `VOICE_SETTINGS_KEYS` parity 单测同步收窄（voice 契约留 9 键：composerEntryHidden、announcementEnabled/Voice/Rate/Lang、dictationLang、personaId、toolBriefEnabled、privacyDisclosureAcknowledged）。

## 4. 状态所有者与事件顺序

**唯一所有者**：`ModelCapabilitiesService`（`packages/services/src/model-capabilities/`，自研模块，架构 adopt 登记）。读快照 + `onDidChange` 订阅；写路径只有 `update(patch)`（zod 校验 → 档案原子写盘 → 凭据变更写 credentialService → 广播）。

```
写入（唯一路径）
  模型设置页表单 ──▶ IModelCapabilitiesService.update(patch)
                       │ zod 校验 → 原子写 model_capabilities.json
                       │ apiKey 字段 → ICredentialService（加密）
                       ▼
                 onDidChange(capabilities) 广播
      ┌──────────────┬───────────────┬────────────────┬───────────────┐
      ▼              ▼               ▼                ▼               ▼
 Host: Jev 装配   Host: embedding  UI: useModel-    Host: 画图服务   （其余 UI 表单
 configSource 重读 端口热切换       Capabilities     （每次请求读     仅回显）
 （签名变更即清    （沿用既有        hook → 语音      快照，天然最新）
  缓存，下一个     refreshDecision- 适配器下一次
  决策 stage 生效） Config 路径）      调用生效）
```

生效时机（UI 各条目须如实标注，不谎称统一）：

| purpose          | 生效语义                                                                   |
| ---------------- | -------------------------------------------------------------------------- |
| decision-jev     | 即时（下一次决策 stage；签名清缓存机制照搬 `jevDynamicProvider.ts:22-49`） |
| embedding        | 即时（端口热切换；已索引向量按 `model_id` 隔离，既有语义不变）             |
| asr / tts        | 即时（下一次听写/播报；渲染进程经 hook 订阅）                              |
| image-generation | 即时（每次工具调用经反向 RPC 取快照）                                      |

服务通道：`ServiceChannels.ModelCapabilities = "model-capabilities"`（`packages/shared/src/channels.ts` 新增）；UI 经新 hook `useModelCapabilities`（与 `useModelProviders` 同构，符合「组件经 hooks 访问服务」）。语音适配器（UI 包）的 `RemoteAsrVendorConfig`/`RemoteTtsVendorConfig` 数据源从 useSettings 改为该 hook；引擎回退树（remote→webSpeech、cloud→system）语义不变。

## 5. UI 信息架构（模型设置页收敛）

### 5.1 导航与条目

`ModelProviderSection` 左导航（`useModelProviderNavigation.ts`）新增第三分组 **「模型能力」**（id `capabilities`，置于 preset/custom 供应商分组之后；固定顺序、**不参与 dnd 排序**）。五个条目与表单：

| 条目     | 表单内容                                                                                                                                                                                                         |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 知识评分 | Jev 开关；provider Select（typesafe/openrouter/ai-gateway）；按 kind 显隐 baseUrl（typesafe）/ baseUrl+modelId（远程两家）；ApiKeyInput（按 kind 分键）；测试连接（沿用 `testJevConnection` RPC 与结果分类文案） |
| 语义嵌入 | 语义开关；本地模型说明行 + 四态状态面 + 下载/重试（自 `KnowledgeSettingsSection.tsx:264-320` 迁入，轮询节奏不变）                                                                                                |
| 语音识别 | 引擎 Select（系统听写/厂商端点）；engine=remote 时显语音供应商（内置模板下拉，§15）+ API Key（内联写卡，§15）+ 模型 id（厂商预设）                                                                               |
| 语音合成 | 引擎 Select（系统语音/云端）；engine=cloud 时显语音供应商（内置模板下拉，§15）+ API Key（内联写卡）+ 音色（按厂商变形，§15）+ 试听按钮（§15）                                                                    |
| 图像生成 | 开关；baseUrl（含常用预设 datalist：OpenAI / 智谱开放平台 / 自填）+ 模型 id + ApiKeyInput                                                                                                                        |

复用现有组件族：连接区模式（baseUrl 输入 + 行内 https 校验警告）抽自 `ProviderCardSections.tsx`；`ApiKeyInput` 改造为可指定凭据键 + 保存回调（留空保存即删除，沿用 `ApiKeyRow` 语义）。

### 5.2 原分区处置

- **knowledge 分区整体删除**：`KnowledgeSettingsSection.tsx` 删除；`settingsPageConfig.ts` 移除注册与桌面门控分支；`SettingsPage.tsx` 渲染分支删除；knowledge i18n 键清理（保留 VaultView 侧 `vault.ask.banner.*` 等运行时消费键）。VaultView `jevOff` 横幅的「去设置」入口随之改跳模型设置页（Jev 开关现址；`vault.ask.banner.jevOff.*` 文案不变）。
- **voice 分区瘦身**：`VoiceSection.tsx` 删除厂商档/引擎区（engine Select、baseUrl、ASR/TTS 模型、音色、apiKey 行及其 i18n），保留行为偏好区（播报开关/语言/语速/系统音色预览、听写语言、入口显隐、persona、工具简报、隐私披露）；分区描述文案改为指向模型设置页。
- 遥测：`userActionTraceCatalog.ts` 新增能力档案动作（toggle/save 类，逐条目），knowledge/voice 旧动作键清理。
- test-ids：`packages/shared/src/test-ids.ts` 新增 `TID_MODEL_CAPABILITY_*`；E2E 同步。

## 6. 图像生成完整链路（F-5/F-6）

### 6.1 架构（VaultSearch 同构，凭据零出 Host）

```
agent 会话
  └─ generate_image 工具（core，恒注册，shouldDefer: true）
       └─ imageGenerationPort（contracts 接口）
            └─ bootstrap: 反向 RPC modelCapability/generateImage（stdio JSON-RPC）
                 └─ Host: imageGenerationService
                      ├─ 读档案快照（enabled/baseUrl/modelId 校验，fail-closed）
                      ├─ 读凭据（credentialService 解密；凭据不落 runtime、不进日志、不进 CLI）
                      └─ 出站 POST {baseUrl}/images/generations（Bearer key）
                           └─ b64_json 优先；仅 url 时 Host 下载（≤20MiB，content-type 须 image/*）
                 ◀─ { imageBase64, contentType, bytes }
       └─ writeToolResultBinaryArtifact（retention "session"）
       └─ ≤200KiB 追加 node_repl_images display（照 image-normalization 先例）；
          否则 text 块写绝对路径（"Image saved to: <path>"，照 persistBrowserScreenshotArtifact）
```

### 6.2 工具契约

- `apps/drora-cli/packages/contracts/src/tools/generate-image.ts`：Input `{ prompt: string(min1, max 4000), size?: string }`（size 自由字符串 + 常用预设说明，不强校验枚举——各家取值集不同）；n 固定 1（F-8）；Output 含 `{ artifactPath, contentType, bytes }` + 错误分类。
- `core/src/tool/handlers/generate-image.ts`：ToolEntry + `shouldDefer: true`（照 `vault-search.ts:75`）；端口缺席/档案未启用/未配置 → 结构化 `ConfigurationError`（文案含「在模型设置页 → 图像生成配置」指引）。
- 注册：`builtInTools` 数组 + `runtime-tools.ts` 门。照 VaultSearch「恒注入 + 运行时错误语义」双层兜底（`server-operations.ts:3622` 先例），不做 include 布尔门。
- 权限：出站 + 潜在计费，走权限确认；粒度对齐现有出站类工具（WebFetch）的 permission 形态，实现时以其为准（见 OQ-2）。

### 6.3 协议与错误语义

- 请求 `{ model, prompt, size?, n: 1 }`，`Authorization: Bearer <key>`；Host 侧超时 180s（生成类接口慢于聊天）。
- 响应 `data[0].b64_json || data[0].url`；base64 载荷上限 8MiB（超出 → 工具报错并提示换小尺寸，防 stdio 大帧风险，OQ-5 实测后可调）。
- 错误分类照 `testJevConnection` 风格：401/403 认证失败文案、429 限流、4xx/5xx 原文透传、坏 JSON/坏 content-type 结构化报错。fail-closed：档案 enabled=false、baseUrl/modelId/key 缺失 → 不出站。
- 新 RPC 方法：`droraProtocolMethods` 增加 `modelCapabilityGenerateImage: "modelCapability/generateImage"`（Host 侧处理器照 `knowledge/search` 在 `droraAgentService.ts` 的分发模式；旧 Host 返回 -32601 时 CLI 翻译为固定不可用文案，照 `vault-search-port.ts`）。

### 6.4 create-pet 兼容

工具以真实 schema 注册即满足 `create-pet` SKILL.md 的发现条件（「Prefer a dedicated image-generation skill… otherwise use an enabled tool with its actual schema」）；工具落地成本地文件后技能自行复制进 job `output_path`，无额外耦合。

## 7. 上游对齐登记

- 官方 provider 体系（schema/registry/facades/provider-node/CDN 同步/provisioning）**零改动**；模型能力档案是纯自研叠加，符合「模块化、可跟踪」原则。
- 自研新增面：shared 契约 `modelCapabilities.ts`、services `model-capabilities` 模块（架构 adopt）、channels 新通道、`drora-protocol` 新 RPC 方法（自研扩展区）、CLI `generate_image` 工具、UI 收敛与 knowledge 分区删除（knowledge/voice 分区均为自研，无上游冲突）。
- `specs/drora-divergence-ledger.md` 不需新增条目（无官方行为分歧；本 spec 自身即决策记录）。

## 8. 验收场景（MC 系列）

| ID    | 场景                      | 通过标准                                                                                                       | 状态（2026-11-04 批次四收口勾验）                                                                                                                                               |
| ----- | ------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MC-1  | 档案服务读写              | update → 文件原子落盘 → onDidChange 收到新快照；坏 JSON 启动降级为全默认 + 备份原文件                          | ✅ 已过（`modelCapabilitiesService.test.ts`，含坏 JSON 降级 + `.corrupt-*.bak` 备份断言）                                                                                       |
| MC-2  | 迁移幂等                  | 含旧 knowledgeJev*/voice* 键的 setting.json + 旧凭据 → 初始化后档案值一一对应、旧键删除、二次启动不重复迁移    | ✅ 已过（`modelCapabilitiesMigration.test.ts` 6 用例 + `modelCapabilitiesService.test.ts` 5 用例；迁移侧含 3 条顺序不变式回归。§12 勘误：此前把两文件合计 11 误记到单文件名下） |
| MC-3  | Jev 热切换                | 模型设置页改 baseUrl → 不重启，下一次检索决策打新端点（沿用 `knowledgeJevHotReload.test.ts` 模式改数据源断言） | ✅ 已过（`knowledgeJevHotReload.test.ts` 改数据源后全绿；knowledgeJev 系列 + contract + host 7 文件 42 用例全过）                                                               |
| MC-4  | fail-closed               | Jev 关/缺 key、embedding 关、asr/tts 引擎非 remote、画图未配置 → 各消费方零出站，错误/关闭文案结构化           | ✅ 已过（`modelCapabilitiesImageGeneration.test.ts` 11/11 零出站断言；Jev 缺配置返回 null、embedding 关/null 纯词法均有零出站断言）                                             |
| MC-5  | UI 收敛                   | 模型设置页五条目可见可存；knowledge 分区消失；voice 分区仅剩行为偏好；双语 i18n 无缺 key                       | ✅ 组件级已过（ModelCapabilityDetail + capabilityNav 20/20、settingsPageConfig/VoiceSection、i18n parity 差集为空）；**浏览器 GUI 验收待人工**（WebdriverIO 环境不可用未执行）  |
| MC-6  | generate_image 正常链     | mock 端点返回 b64 → artifact 落盘（session retention）+ 路径 text 块 + ≤200KiB 时 display；消息流可见图片      | ✅ 已过（core `generate-image-handler.test.ts` 8/8 + services 11/11 b64/url 双路径；display 投影回归 70/70）                                                                    |
| MC-7  | generate_image 不可用语义 | 档案未启用/Host 缺处理器（-32601）→ 结构化 ConfigurationError，含设置页指引                                    | ✅ 已过（bootstrap `generate-image-port.test.ts` 5/5：-32601 翻译/透传/parse 防漂移；services disabled + not_configured 含设置页指引）                                          |
| MC-8  | generate_image 错误分类   | 401/429/5xx/坏载荷各自文案；>8MiB 拒绝                                                                         | ✅ 已过（services 11/11：401/403/429/4xx/5xx 透传 + 坏 JSON + 8MiB/20MiB 超限 + 网络异常 + 凭据不进文案）                                                                       |
| MC-9  | create-pet 集成           | 配置画图后 create-pet 流程经 generate_image 产出宠物图（浏览器验收或手工脚本）                                 | ☐ **未执行**（真机/浏览器验收未做；静态兼容性依据已记录：工具以真实 schema 注册满足技能发现条件，见 §11 批次三）——**待人工验收**                                                |
| MC-10 | 语音引擎切换              | 模型设置页切 ASR 引擎 → 下一次听写走新引擎；回退树（remote 失败→webSpeech）不回归                              | ✅ 单测面已过（voicePersonas / interruptCommandFlow / useVoiceAnnouncement.wiring / voiceComposerEntryState 全绿，回退树纯函数语义未动）；**真实听写/播报浏览器实测待人工**     |

测试落点：services 层档案/迁移/画图服务单测（drora 双显式清单）；CLI core 工具 handler 测试（`tests/`，vitest）；UI settings 组件测试；既有 `knowledgeJev*` 系列测试改数据源后保持全绿。

## 9. 分批实施计划

1. **批次 1（数据层）**：shared 契约 + services 档案服务（含迁移、订阅、channel）+ Jev 装配 / embedding 端口切换数据源（旧测试改造）。
2. **批次 2（UI 收敛）**：模型设置页「模型能力」分组五条目 + knowledge 分区删除 + voice 分区瘦身 + i18n/遥测/test-ids + 语音适配器改 hook。
3. **批次 3（画图链路）**：contracts schema + core 工具 + bootstrap 端口 + drora-protocol 方法 + Host 画图服务 + 错误语义。
4. **批次 4（收口）**：MC 全量勾验、typecheck/lint/architecture:check、双语复查、spec 状态更新。

## 10. 开放问题

| #    | 问题                                                                         | 处置                                                     |
| ---- | ---------------------------------------------------------------------------- | -------------------------------------------------------- |
| OQ-1 | 画图 baseUrl 预设清单与默认建议（智谱 CogView-4-flash / OpenAI dall-e-3 等） | 实现批次 3 时与用户确认一次 datalist 内容                |
| OQ-2 | generate_image permission 粒度（每次确认 vs 首次确认 allowlist）             | 实现时对齐 WebFetch 现行形态，分歧再问                   |
| OQ-3 | 远程 embedding 端点（mode:"remote"）                                         | schema 预留、解析器 fail-closed，需求出现另立卡          |
| OQ-4 | provider apiKey 明文（provider_config.json）统一加密                         | 独立议题不进本次；档案侧已统一加密，作为未来对齐方向记录 |
| OQ-5 | stdio 反向 RPC 大载荷帧上限实测（8MiB base64）                               | 批次 3 实测，必要时降上限或分块                          |

> OQ 处置回写（2026-11-04）：OQ-1 按批次二实现为 OpenAI/智谱两组预设 datalist，未与用户二次确认内容；OQ-2 批次三落 WebFetch 同构形态、patternSources 用 toolName（见 §11 偏离 8）；OQ-5 真机实测未做，服务层已按 8MiB/20MiB 上限实现并有测试锁行为。

## 11. 实施记录（2026-11-04 收口）

四批次施工全部完成于 2026-11-04 同日。批次一/二/三逐批经合规审查均「通过」（mustFix 0 遗留）；独立评审八项实跑核验、mustFix 0、finding 7 条均无需修复处置。

### 11.1 批次概要

| 批次            | 范围（§9 计划对应）                                                                                                                                                                                                                                                                                                                                                                                                          | 规模         | 代表性验证（施工报告 + 审查复跑）                                                                                                                                                              |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 批次 1 数据层   | shared 契约 `modelCapabilities.ts`（purpose/档案 schema/凭据键/迁移映射单一出处）、services `model-capabilities` 模块（档案服务、一次性迁移、onDidChange 订阅、channel）、Jev 装配与 embedding 端口数据源切换、knowledgeJev 系列测试改造；合规两项 mustFix：标记落盘门控（markerPersisted）与凭据写成功才删旧键（saveCredentialOrWarn）                                                                                      | 30 文件      | MC 测试 2 文件 11 用例全过（含 3 条顺序不变式回归，chmod 0o500 真实构造标记落盘失败窗口）；全量 drora 537 文件 534 过（唯一失败 userActionTraceCatalog 系并行 persona 未提交工作，与本批无关） |
| 批次 2 UI 收敛  | 模型设置页「模型能力」第三分组（固定顺序不参与 dnd）五条目表单（全经 `useModelCapabilities` hook）、knowledge 分区整体删除（组件/注册/渲染分支/i18n 43×2 键/knowledge-jev shim 原子收尾）、voice 分区瘦身为纯行为偏好、AppSettings 14 键删除 + parity 单测、i18n 双语 80×2 新键、遥测 `settings.model_capabilities` 组 21 动作（§12 勘误：此前误记 22）、`TID_MODEL_CAPABILITY_*` 10 个、迁移源改造 readRawLegacyAppSettings | 约 70 文件   | 全量 drora 540 文件 4604 用例全过；fork-isolated 161 用例全过；i18n 双语键集 parity 差集为空；desktop e2e tsconfig tsc exit 0                                                                  |
| 批次 3 画图链路 | CLI contracts generate-image schema + 端口、core 工具 handler（shouldDefer、恒注入、artifact 落盘 + node_repl_images display 投影）、bootstrap 反向 RPC 端口（-32601 → ConfigurationError）、shared `modelCapability/generateImage` 方法 + schema、Host `imageGenerationService`（fail-closed、凭据零出 Host、OpenAI images 兼容出站）+ droraAgentService 分发 + node.ts 接线                                                | 30 文件      | core 8/8、bootstrap 5/5、services 11/11；回归 main-tool-pool 12/12、display/tool-search 70/70、分发相关 14/14；architecture:check 0 violations                                                 |
| 批次 4 收口     | MC 全量勾验（§8 状态列）、spec 状态行更新、本文实施记录、终局门禁复跑                                                                                                                                                                                                                                                                                                                                                        | 本 spec 文档 | 终局门禁见 11.2                                                                                                                                                                                |

### 11.2 终局门禁（2026-11-04，工作区含并行 persona 未提交改动）

| 门禁               | 结果      | 说明                                                                                                                                                                                       |
| ------------------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| typecheck          | ✅ exit 0 | 含 CLI bootstrap --noEmit；批次三期间曾被批次二 UI 中间态暂时挡，终局已复绿                                                                                                                |
| lint               | ✅ exit 0 | 0 errors；warnings 为既有基线                                                                                                                                                              |
| architecture:check | ✅ exit 0 | violations 0 / baseline 0 / new 0（新模块 services-model-capabilities、ui-model-capabilities 已 adopt 登记；4 个 CLI 新文件照 VaultSearch 先例例外登记）                                   |
| test:drora         | ✅ exit 0 | 540 清单文件全过（4604 用例）                                                                                                                                                              |
| fmt:check          | ❌ exit 1 | 工作区红基线（批次二盘点 85 文件失败、其中 61 个与本工作无关：persona 文档、zcode-cua、docs/voice-\* 等）；本工作侧 architecture-policy.yaml 因并行批次同文件追加未格式化，留统一 fmt 收口 |
| CLI typecheck      | ❌ exit 1 | turbo 2.9.14「Could not find turbo.json or turbo.jsonc」——与基线门禁完全一致（turbo.json 在 apps/drora-cli 在场且未修改）；CLI 真门禁以各包 build/tsc 为准，批次三分包全过                 |
| CLI build          | ❌ exit 1 | 同上 turbo 探测失败；contracts/core/bootstrap 各自 build(tsc) + tsc --noEmit 均 exit 0                                                                                                     |

### 11.3 与 spec 的偏离清单

1. **ApiKeyInput 未按 §5.1 原文改造**（批次二）：ApiKeyInput 是绑定 provider 表单状态机的纯受控输入，强加凭据键/保存语义会耦合 credentialService；改为新模块 `CapabilityFormParts.tsx` 复用其模式（password + 显隐）与 ApiKeyRow 语义（留空保存即删、存在性态、明文不回显），对既有 provider 表单零改动。
2. **迁移源改读原始 setting.json**（批次二，§3.3「实现口径」已回写）：schema 删 14 键后 `settingService.get()` 的 z.object 解析会 strip 旧键，迁移读不到旧值；新增 `readRawLegacyAppSettings` / `resolveAppSettingsFilePath` 导出（settingService 同一文件同一解析规则单一出处），经档案服务 deps 注入。
3. **旧键物理清理从「undefined 补丁」改「空补丁整写一次」**（批次二，§3.3 已回写）：patch schema 同样 strip 未知键；清理改为 `settingService.update({})` 写锁内重解析整写，旧键物理消失；删除仍以标记落盘成功为前提。
4. **旧凭据常量删除后旧键值降级为冻结字面量**（批次二）：`VOICE_VENDOR_CREDENTIAL_KEY` / `KNOWLEDGE_JEV_*` 三常量物理删除后，旧键值以 `MODEL_CAPABILITIES_LEGACY_CREDENTIAL_KEYS` 冻结字面量仅存于迁移表（单一出处）；批次一曾以 shim 过渡导出维持编译，批次二原子收尾。
5. **persona 云音色双存储**（批次二，§3.3 已回写）：物化写改为 appSettings 四行为键 + 档案 `tts.voice` 成对写（`buildVoicePersonaCapabilityPatch`），显示派生 `resolveVoicePersonaSelection` 双读。
6. **jevOff 横幅跳转目标**（批次二，§5.2 已记）：VaultView「去设置」改跳 modelProvider 分区而非 capability 深链（pending target 机制仅支持 coding plan id），`vault.ask.banner.jevOff.*` 文案未动。
7. **迁移删除顺序不变式强化**（批次一 mustFix，超出 §3.3 原句但符合意图）：标记落盘成功才清理旧 AppSettings/旧凭据键（markerPersisted 门控，落盘失败保留全部旧键、下次启动重迁移收敛同一档案值）；新凭据键写成功才删旧凭据键（decision-jev 三键逐一门控、voice 双写两腿都成功才删）；services 模块 CONTRACT.md 增「迁移顺序不变式」条目。
8. **generate_image permission patternSources 用 toolName**（批次三，OQ-2 处置）：形态逐字段对齐 WebFetch（needsApproval true / alwaysAllowPatternSources / denyPriority beforeAsk / riskLevel medium），唯 patternSources 用 toolName 而非 network——出站 baseUrl 是用户档案配置的固定端点、模型可控面只有 prompt 文本。
9. **恒注入无 include 门**（批次三，符合 §6.2 口径）：builtInTools 数组直入 + server-operations 恒注入端口，runtime-tools/impl/call-runner 全链接线；与 VaultSearch 的差异在 handlers/index.ts 注释说明。
10. **架构登记格式噪音**：architecture-policy.yaml 被 architecture:adopt 工具按自身 YAML 风格整文件重写（约 350 行括号空格重排），语义新增仅三处（services-model-capabilities 登记、services-drora-extensions requires、shared-contracts publicEntrypoints）；不手工回退格式噪音（同文件叠有并行 persona hunk，覆印风险），后续审读以语义三处为准。
11. **未做项**：MC-9 create-pet 真机/浏览器验收（未做，§8 已标待人工）；OQ-5 8MiB base64 stdio 帧真机实测（服务层已按 8MiB/20MiB 上限实现并有测试锁）；E2E voice-lifecycle 迁移新 TID 后仅 e2e tsconfig typecheck 通过，WebdriverIO 浏览器验收未执行（环境不可用）。
12. **既有问题（非本工作引入，未修）**：core 内 vaultSearchPort 传递链断裂（runtime-tools 传入 createToolExecutor，但 impl.ts 构造 deps 漏拷、call-runner 不读，VaultSearch context 恒 undefined），建议独立工单；CLI turbo typecheck/build 探测失败为基线问题（turbo.json 在场未改）。

### 11.4 逐批审查与独立评审结论

- **批次一：通过**。两项 mustFix 真实落地且逻辑闭环（markerPersisted 门控 + saveCredentialOrWarn 逐键/双腿门控，双重保险），3 条顺序不变式回归钉住；审查环境复跑 MC 测试 11 用例、knowledgeJev 系列 42 用例、architecture:check、oxlint、typecheck 全绿。
- **批次二：通过**。八项逐条实证：五条目字段符合 §5.1（七个 UI 文件全部仅经 hook）、knowledge 分区彻底删除（i18n 43×2 键 grep 实证）、voice 瘦身到位（旧凭据键引用清零、回退树语义未动）、14 键删除完整（parity 单测复跑通过、迁移源改造正确）、官方 provider 目录零改动、persona 未提交工作完好、i18n 双语 80+80 对等、测试全部复跑（全量 540 文件 4604 用例、fork-isolated 161/161）。如实说明：fmt:check 全仓红为既有基线、architecture-policy.yaml 留统一 fmt 收口；E2E 浏览器验收未执行。
- **批次三：通过**。七项逐条实证：链路形态严格符合 §6.1（凭据零出 Host）、shouldDefer + 恒注册全链接线完整、RPC 方法 + -32601 翻译、§6.3 全部落实（n:1、180s、b64 优先、≤20MiB url 下载、8MiB 上限、错误分类）、fail-closed 零出站、官方 provider 零改动、三层测试复跑全绿；分包替代验证全部复跑。如实报告：root typecheck 曾被批次二中间态挡、MC-2 迁移测试曾因批次二并行重构短暂红、MC-9 真机与 OQ-5 未做留批次四。
- **独立评审：mustFix 0，finding 7 条均无需修复处置**。八项实跑核验：上游零侵入（provider/provider-node/config 无匹配、被改文件无还原头）、契约键单一出处（新键字面量仅 shared/contracts/modelCapabilities.ts，生产/消费全走常量）、旧路径真死（14 旧键 + 旧凭据键字面量仅剩迁移表冻结值）、单一所有者（Host 唯一构造点单实例、文件锁内重读-合并-原子写）、fail-closed（三处零出站断言）、仓库规范（UI 全经 hook、无 console.\*、文件 IO 全异步、双语 8071=8071）、测试质量（MC-1..MC-8 断言真实，实跑 23 个相关测试文件 213 用例全绿）、spec 符合度（F-1..F-8 逐条无未声明偏离）。MC-9 属批次四收口项，如实说明未落地。

## 12. 审查修复记录（2026-11-04 第二轮，两波深审 + 对抗核查后实施）

背景：批次四收口后经两波独立深审（上游零侵入/spec 符合性/产品兑现 + 架构治理/规范安全/测试诚实性）与对抗核查轮，确认以下缺陷并当日修复。修复原则不变：官方 provider 体系零改动、模块化叠加。

| #             | 缺陷                                                                                                                                                                                                                                                                                                           | 修复                                                                                                                                                                                                                                                            | 拦截测试                                                                                                                                |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| ND-1          | 桌面 renderer 的 `RemoteServiceAccess` 漏建 `IModelCapabilitiesService` 代理 getter——四齐一漏（Host 注册/accessor 声明/hook 消费齐，唯独代理缺），生产中五条目恒「不可用」、语音 asr/tts 档案消费恒缺省（组件测试因 mock hook 全绿）                                                                           | 构造器补 options 门控 getter（照 sourceServerManagementService 先例，远端 Host 不注册该 channel 故不裸加）+ `main.tsx` base 连接开启 + messageport options 透传                                                                                                 | `packages/client/test/remoteServiceAccess.test.ts`（3 用例：门控开建代理/缺省 undefined/先例不破）                                      |
| F-1           | `generate_image` 未登记 `ZCODE_KNOWN_TOOL_NAMES` → identity unknown 落 fallback 卡，CLI 产出的 `node_repl_images` 展示载荷在消息流零消费（分享投影因按 display.kind 分流不受影响）                                                                                                                             | shared 登记工具名 + 新 `image-generation` family；UI 新增 `GenerateImageToolCallBlock`（复用 NodeReplImageGrid 渲染内联图、大图走路径文本）+ resolveRenderer 分支 + toolDisplay 策略 + i18n 双语                                                                | `apps/drora-cli/packages/core/tests/generate-image-tool-identity.test.ts`（builtInTools ⊂ known 表 parity，历史差集 28 名逐个具名豁免） |
| 取消不贯通    | 端口无 signal、requestClient 不传 options、handler 的 abortSignal 只接 artifact 写入——用户打断后 Host 计费出站跑满 180s                                                                                                                                                                                        | 端口接口加 `options.signal` → bootstrap 透传 `requestClient(..., { signal })` → handler 传 `context.abortSignal`；handler 测试断言 signal 透传                                                                                                                  | `generate-image-handler.test.ts` 更新（8/8）+ `generate-image-port.test.ts`（5/5）                                                      |
| F-2           | 权限弹窗对 generate_image 只显裸工具名（工具声明 `permission.reason` 运行时零消费、通用文案被过滤），用户批准出站计费操作无计费语境                                                                                                                                                                            | PermissionDialog 按工具名（normalizeDroraToolName 判定）补本地化出站/计费说明行 + 双语 i18n；**不动冻结的 display wire union**（新增 kind 会破坏旧客户端，tool-result-metadata 冻结警告明确 gate 事实走工具入参/UI 层）                                         | 既有 PermissionDialog 测试面 + 手工验收（弹窗形态待 GUI 验收一并）                                                                      |
| trim/逐键遥测 | 文本档行 onChange 直写：每击键一条遥测 trace + 一次全档案原子写/广播，且 save handler 的 trim 经快照回显回灌吞输入尾随空格                                                                                                                                                                                     | `CapabilityTextValueRow` 草稿化（与 baseUrl 行同形态）：本地草稿 + onBlur 提交（trim 只在提交时），五处调用方零改动                                                                                                                                             | `ModelCapabilityDetail.test.tsx` 更新（音色行断言改 blur 提交，20/20）                                                                  |
| F-5           | capability 无深链命名空间——jevOff 横幅等运行时入口只能跳模型设置分区级                                                                                                                                                                                                                                         | settingsNavigation intent 增 `modelCapabilityPurpose`（sessionStorage 键 + 事件 detail + 消费互斥语义：purpose 优先）；ModelProviderSection `applyModelProviderTarget` 认领 `capability:` 节点（非法 purpose 走 invalid 提示）；jevOff 横幅直达「知识评分」条目 | `packages/ui/test/settingsCapabilityDeepLink.test.ts`（3 用例：往返/互斥/供应商回归）                                                   |
| 清理          | legacyMigration 旧凭据删除失败完全静默；V4ComposerVoiceEntry.test mock 携带已删旧键未 mock useModelCapabilities；契约注释块重复；「八键」注释 ×5 未随 9 键同步；死导出 5 处（ModelCapabilitiesLegacySettingsKey/ModelCapabilityDetailEntryProps/CLI 三类型别名等）；生产方硬编码分组 id 绕过 NAV_GROUP_ID 常量 | 逐项修复（详见各文件 §12 注释）；contract.example.ts 为架构治理强制四件套工件**不删**（对抗核查推翻「死文件」误判）                                                                                                                                             | V4ComposerVoiceEntry 10/10；全量验证见下                                                                                                |

修复后验证（2026-11-04）：全仓 typecheck exit 0；UI 侧定向测试（模型能力 20/20、深链 3/3、V4 语音 10/10、client 代理 3/3）；CLI core parity 2/2 + handler 8/8 + bootstrap 端口 5/5。全量门禁见本轮工作记录。

登记为后续项（不属本轮缺陷）：

- **Host 侧取消协议扩展**：CLI 侧 signal 已终止 pending RPC，但 Host 出站 fetch 仍跑满 180s（计费面）——需 drora-protocol 取消通知（照 providerRuntimeHeadersCancelled 先例）从 Host 侧 abort 出站，另立工单。
- **jevAssembly 共享 credentialService 注入**：文档化有意缺省（功能等价、实例无缓存），后续装配优化时注入。
- **上游共享触点登记**：`settings/model-provider-section` 的本役加法与等价改写按 ledger 5 先例登记 `specs/drora-divergence-ledger.md` 台账 13。
- vaultSearchPort 传递链断裂（既有、非本役）：独立工单。

## 13. 供应商引用式重构（2026-11-05 定稿，用户裁定「可以」后实施）

### 13.1 背景与裁定

用户两轮追问确立的方向：**key 单点存储**——同供应商的 apiKey 不应在能力档案里录第二遍，直接复用官方模型管理（provider 体系）已保存的连接信息。2026-11-05 复核推翻了首轮「暂不做」裁定所依据的两笔账：

1. 「key 明文是安全降级」不成立——聊天 key 本就明文于 `provider_config.json`（官方设计，provider-bundled-persistence），能力 key 跟随走明文是**全仓一致**而非降级；加密是含聊天 key 的全仓独立议题。
2. 「等上游出官方多模态管理」是拖延——key 落在官方体系内，将来上游出任何新设计只需迁移路由表，key 一动不动，比现状（key 双存储）**更好迁移**。

### 13.2 目标形态（供应商即唯一连接层，能力即路由表）

```
官方模型管理（零 schema 改动，用官方自定义供应商现成能力）
  供应商卡 = baseUrl + apiKey（聊天/画图/语音共用，key 只此一份）
                    ▲ 出站时实时读取（provider facade 公开入口 / renderer 经 RPC 代理）
模型能力档案（自研 schema 改形）
  条目 = providerRef（指向 providerId）+ modelId + 可选 baseUrl 覆盖
  不再自含任何 apiKey 字段
```

### 13.3 范围裁定

| 能力                                                          | 处置                    |
| ------------------------------------------------------------- | ----------------------- |
| image-generation / asr / tts（标准端点形状）                  | **改引用式**            |
| decision-jev（System One 专用线协议，按 providerKind 分三键） | 维持自含现状（§3 原案） |
| embedding（本地 ONNX 资产，无端点无 key）                     | 不适用，不动            |

### 13.4 迁移与表单裁定（用户已确认）

- **存量迁移**：按条目 baseUrl 在官方模型管理**自动建自定义供应商卡**（无感迁移；卡名取条目用途，key 从旧凭据键导入），条目转 providerRef 后删旧键。
- **表单形态**：只给「选供应商」下拉 + 「去新建供应商」跳转，**不保留**手填 baseUrl/key 兜底形态（单形态，避免解析双分支）；仅留可选 baseUrl 覆盖（网关分域名边缘）。**§15 扩展**（2026-11-05 同日，用户裁定「照抄社区成熟做法」）：asr/tts 表单的供应商下拉升级为「内置语音供应商模板」视图（§15）——模板是卡的策展视图（host 反查 + 缺卡自动建），API Key 录入面内联回表单但**存储仍单点落所选供应商卡**（`persistProviderApiKey` → overlay），key 双录禁令不破。
- baseUrl 覆盖与 providerRef 的键值并存规则：**手填覆盖优先，留空继承供应商卡**。

### 13.5 改动面清单（实施依据）

1. 契约 `modelCapabilities.ts`：三条目改形（providerRef/modelId/baseUrlOverride），删自含 apiKey 语义与 asr/tts/image-generation 三凭据键定义；Jev 三键保留。
2. 解析层 `model-capabilities/`：连接信息经 providerSettingsFacade 公开入口读；供应商被删/无 key → 现行 fail-closed（not_configured）语义不变；迁移器：读旧键 → 自动建卡 → 条目转 providerRef → 删旧键（幂等标记沿用）。
3. Host 消费：imageGenerationService、node.ts 装配。
4. Renderer 消费：useVoiceComposerEntry/useVoiceAnnouncement 经 providerSettingsService RPC 代理读供应商连接（ND-1 修复已验证链路）；回退树不变。
5. UI：三表单改「供应商下拉 + modelId（+可选覆盖）」；供应商卡 detail 底部反向关联纯展示；i18n/遥测/test-ids 同规格补齐。
6. 注意点：聊天选择器会出现无模型的能力专用卡（空列表自然不误导）；供应商卡随 provisioning 面同步远端（对远端语音有利，key envelope 实现时核对 allowlist）。

### 13.6 实施记录（2026-11-05 当日完成）

- 契约：schemaVersion 1→2（三条目 providerRef/modelId/baseUrlOverride + migratedToProviderRef 标记）；凭据键收缩至 decision-jev；旧自含键冻结入迁移表 `MODEL_CAPABILITIES_LEGACY_CREDENTIAL_KEYS.selfContained`。
- 解析层：读取层 upgradeV1FileToV2（v1 自含 baseUrl 保底进 override 作迁移线索）；providerRefMigration（按 override+旧键自动建卡回填，标记落盘成功才删键）；createProviderCard 走 late-bind（Host 构造时序：档案服务先于 providerRuntime，attachProviderCardCreator 回填）。
- Host：imageGenerationService 依赖改 resolveProviderConnection（node.ts 经 providerSettingsFacade.getView 按 providerId 取卡，access api-key 判型）；§13 建卡器 createPersonalProvider+overlay（group:custom/api-key/openai-chat-completions）。
- Renderer：useVoiceComposerEntry/useVoiceAnnouncement 经 providerSettingsService.getView 解析（连接态 vendorConnection/cloudApiKeyRef 三态保留：未加载→system 首句、确认缺失→持续 system、已解析→cloud；回退树与连败回落零变化）；引擎签名 baseUrl 分量替换为 providerRef+override。
- UI：CapabilityProviderRefRow（下拉）+ useCapabilityProviderOptions（enabled 且 baseUrl+api-key 完整的卡）；三表单改「供应商+模型（+音色/覆盖）」，ApiKey 行删除；图像配置行不门控开关（v1 行为一致）；TID_MODEL_CAPABILITY_PROVIDER_SELECT 新增；i18n 双语 +10 键。
- 测试：services 三文件 §13 化（凭据断言→decision-jev 分键/自含冻结键；画图 mock credentialService→resolveProviderConnection）；wiring 18/18（providerConnectionControls 控制柄 get/set/hold/reset，门闩 connectionGate 承载 pending 三态）；表单 20/20（供应商 mock providers:[]）；override 行 testid 沿用原 base-url-input id（E2E 兼容）。
- 门禁终态：typecheck=0 / architecture=0 violations / lint=0 / test:drora 1874 过 7 跳 / 表单+catalog+i18n 34 绿。

## 14. 火山引擎 TTS 协议适配（2026-11-05 立项，用户选路线 A）

### 14.1 背景

用户要台腔妹子播报音色：火山引擎 bigtts 系列有「湾湾小何」(`zh_female_wanwanxiaohe_moon_bigtts`，台湾腔普通话女声；命名规范与官方 2.0 音色同族——对照 TVB 女声 2.0 `zh_female_tvbnv_uranus_bigtts`；ListenHub 台腔「灵依」音色 id 即同款)。但火山走自有 v3 协议（豆包语音 API），非 OpenAI 兼容 `/audio/speech`，供应商卡不能填卡即用。用户裁定路线 A：适配分支。

### 14.2 协议形状（社区已验证实现 + 火山文档）

- `POST {baseUrl}/api/v3/tts/unidirectional`（NDJSON 流式）
- Headers：`X-Api-Key`（新版控制台单 API Key）、`X-Api-Resource-Id`、`X-Api-Request-Id`（uuid）、`Content-Type`。**头名勘误存档（2026-11-06，curl 预检探针三发实证）**：§14 初版支持的旧版复合模式把 App 侧头名误作 `X-Api-App-Id`——官方文档与火山 CORS 预检白名单均为 `X-Api-App-Key`，错名不在白名单导致复合模式 renderer 直连自始不可用（预检 403 形态的 `Request header field ... is not allowed`）；曾改对为 `X-Api-App-Key`，**复合模式随后整体移除（§15.9 用户裁定），本勘误仅存档**。**单 Key 形态（唯一支持形态，2026-11-05 官方文档核实）**：新版语音控制台（`console.volcengine.com/speech/new`）鉴权为单 API Key——发 `X-Api-Key` 头；该头不在火山 CORS 白名单（实测）且浏览器侧无替身头（Authorization 各形态探针均 `app key not found`）——已按 §15.8 用户裁定「代理根治」由桌面主进程出站代理解决。
- Body：`{user: {uid}, req_params: {text, speaker, audio_params: {format: "mp3", sample_rate: 24000, speech_rate, loudness_rate}}}`
- 响应逐行 JSON：`{code, message, data?}`——code 0 且 data = base64 音频分片；code 20000000 = 合成结束；其他非零 = 错误
- 资源 ID 推断：speaker 含 `uranus` → `seed-tts-2.0`；`S_` 前缀 → `seed-icl-1.0`；其余（含 `moon_bigtts`）→ `seed-tts-1.0`
- 凭据（§15.9 裁剪后唯一形态）：供应商卡 API Key = 新版控制台单 API Key；旧版 `AppID:Access Token` 复合形态**不再支持**（裁定见 §15.9）

### 14.3 适配实现（renderer cloudTtsAdapter）

- 识别：baseUrl host = `openspeech.bytedance.com` → 火山分支（其余走既有 OpenAI 形状，零变化）
- 请求：`{model}` 字段（能力条目「播报模型」）映射 speaker；`speed` 乘数 0.25–4 → 火山 `speech_rate` [-50,100]（`(rate-1)*100` 取整钳制）；`voice`（厂商音色）火山侧不用（音色即 speaker）
- 响应：逐行 JSON 解析 → base64 分片拼接 → Blob(mp3) → playBlob（打断/连败回落语义零变化）
- 错误：非 2xx HTTP / 链接期 code 非零 / 无音频分片 → 单句 error（回落计数照旧）；apiKey 为空串 → fail-closed（无出站）；凭据恒以 `X-Api-Key` 单头发送（§15.9 裁剪后无形态分派）
- 隐私边界不变：日志零 apiKey/零合成文本

### 14.4 验收

- 单测：请求形状（headers/body 断言）、NDJSON 解析（分片拼接/结束标记/错误码）、凭据 fail-closed（空白零出站）、资源 ID 推断、既有 OpenAI 路径回归
- 实机：火山引擎新版语音控制台开通豆包语音合成大模型 → 供应商卡（baseUrl=openspeech.bytedance.com、API Key=新版单 API Key）→ 语音合成选卡 + 播报模型 `zh_female_wanwanxiaohe_moon_bigtts` → 播报出声

## 15. 语音供应商模板与试听（2026-11-05，用户裁定「照抄社区成熟做法」）

### 15.1 背景与裁定

§13 落地后实测用户仍不会配置语音供应商（要理解「卡」概念、建卡需跳转、音色手填裸 ID、失败静默回落无感知）。对照 Open WebUI / LobeChat / SillyTavern / Cherry Studio 四家社区客户端调研（供应商内置模板名单、音色从不手填裸 ID、试听近乎标配、单层内联配置），用户裁定：**语音配置阶段直接选供应商 + 内置对应厂商音色，照抄社区 UX**；但存储层维持 §13（key 单点落卡），只改录入面。

### 15.2 语音供应商模板注册表（voiceVendorRegistry，LobeChat 同构厂商矩阵）

UI 本地静态注册表（`packages/ui/src/settings/model-capabilities/voiceVendorRegistry.ts`），每模板：`vendorId` / 双语名 / `canonicalBaseUrl`（自动建卡用）/ `matchHost`（按卡 baseUrl host 反查）/ 凭据形态提示 / `apiKinds`（tts/asr 子集）/ `voices`（内置音色预设，value=厂商原始 id、label=友好名）/ `models`（模型预设）/ `asrModels`（ASR 模型预设）。收录纪律：**只收 OpenAI 兼容端点形状的厂商**（火山是唯一已适配的自有协议特例），预设取值一律官方文档/多镜像交叉核实，不凭记忆编 ID。

| 厂商                 | baseUrl                            | 能力                                               | 模型预设                                                                 | 音色预设                                                                                                                         |
| -------------------- | ---------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 火山引擎（豆包语音） | `https://openspeech.bytedance.com` | tts                                                | —（speaker 即音色）                                                      | moon_bigtts/uranus 两族 10 音色（含湾湾小何）；来源 tone-list-3，2026-11-05                                                      |
| SiliconFlow          | `https://api.siliconflow.cn/v1`    | tts+asr                                            | CosyVoice2-0.5B / MOSS-TTSD-v0.5；SenseVoiceSmall / TeleSpeechASR        | CosyVoice2 官方八音色（完整 `模型:音色` 形态）；来源 docs.siliconflow.cn，2026-11-05                                             |
| OpenAI               | `https://api.openai.com/v1`        | tts+asr                                            | gpt-4o-mini-tts / tts-1 / tts-1-hd；gpt-4o(-mini)-transcribe / whisper-1 | 11 音色（6 经典 + ash/ballad/coral/sage/verse）；来源 platform.openai.com TTS 指南，2026-11-05                                   |
| Groq                 | `https://api.groq.com/openai/v1`   | tts+asr                                            | playai-tts（仅英/阿语）；whisper-large-v3(-turbo)                        | `<Name>-PlayAI` 形态 10 音色；来源 console.groq.com/docs/text-to-speech + 多镜像，2026-11-05                                     |
| ElevenLabs           | `https://api.elevenlabs.io/v1`     | tts（兼容端点仅 TTS，transcriptions 未核实不登记） | eleven_flash_v2_5 / eleven_multilingual_v2 / eleven_turbo_v2_5           | **无内置音色**——官方默认音色 ID（Rachel 等）退役/限期下线，音色行自由填 Voice ID；来源 elevenlabs.io compat 文档线索，2026-11-05 |

- 下拉还含「自定义端点」区：未命中任何模板 host 的既有启用卡照旧直选（§13 行为保留）。

### 15.3 表单形态（asr/tts 共用 VoiceVendorProviderRow）

- **语音供应商行**：下拉 = 内置模板（标注「已连接/未配置 Key」，host 反查现有卡；优先复用当前 providerRef 卡）+ 分隔 + 自定义卡区。选中模板且无命中卡 → 程序化建卡 `createPersonalProvider({ providerName: 本地化名, initialConfig: { access: { type: "api-key" }, api: { type: "openai-chat-completions", baseUrl: canonical } } })`（LoginApiKeyForm 先例；api.type 与 §13 迁移建卡同款，出站链路不消费该字段），随后条目 providerRef 指向新卡。空态「去新建供应商」按钮路径随之消失。
- **API Key 行**（内联）：复用 ApiKeyRow 语义（留空保存即删除）；onSave → `persistProviderApiKey`（`provider_config.json` 单点，§13 禁令不破）。火山卡凭据形态提示：新版控制台单 API Key（§15.9 裁剪后唯一形态）。
- **音色/模型行按厂商变形**（LobeChat 同构）：火山 = 单行「音色」Select（写 `modelId`——火山协议 speaker 即音色；预设外已填 id（如复刻 S\_ 系）以「保留当前」项呈现不丢失）；其余内置厂商 = 「播报模型」Select（`models` 预设）+「音色」Select（`voices` 预设），均带「保留当前」兜底（预设外存量值不丢失）；无音色预设的厂商（ElevenLabs）音色行退自由文本；自定义端点卡 = 双行自由文本 + 通用 OpenAI 兼容预设 datalist。厂商切换不改写另一形态的存量字段（未用字段无害）。
- **试听按钮**（仅 tts）：固定句「你好，这是 Drora 的语音播报试听。」走当前表单态 `synthesizeOnce` 合成并直接播放；`modelId` 空则禁用；合成中禁用+spinner；失败 toast（试听失败：\<适配器错误消息\>，含厂商 status/凭据形态提示），成功 toast。**fail-visible：把 §9.6.5-3 静默回落从「播报期无感」变为「配置期可感知」，不改变播报回落逻辑本身**。ASR 无试听（需麦克风录制，backlog）。
- **ASR 连接重解析与模型预设按厂商**（同批次补）：①听写入口连接解析订阅 `providerSettingsService.onDidChange`——卡上 Key 变化（内联粘贴/清空/他窗修改）即时重解析，值等价保持旧引用防无谓重渲染；对齐 TTS 的懒解析语义（原实现只挂条目依赖，Key 变化后入口以旧态出站或误回落 webSpeech）；②注册表增 `asrModels` 字段（SiliconFlow=SenseVoiceSmall/TeleSpeechASR，火山恒空），ASR 模型行预设按命中厂商给值，自定义端点出通用 OpenAI 兼容预设（whisper-1/gpt-4o-transcribe/SenseVoiceSmall）。

### 15.4 适配器新导出（cloudTtsAdapter）

- `synthesizeOnce(config, text, opts?: { voice?, rate?, fetch?, signal? })`（§15 审查勘误：补 rate/signal 两参）：按 `isVolcanoTtsEndpoint` 分派火山分支 / 抽出的 OpenAI 分支；失败 throw（消息含厂商返回 status/code，供 toast 直显；不含 apiKey/合成文本——隐私边界不变）。
- `playTtsBlob`：原 `defaultPlayBlob` 闭包提升为模块导出（实现不变）；`deps.playBlob` 注入点兼容。
- 火山单 Key：`parseVolcanoCredentials` 双形态（冒号分隔 = 旧版复合；单值 = 新版），空串仍 null（fail-closed）。**§15.9 勘误：该函数及双形态已随复合模式移除删除，凭据恒单 Key（`X-Api-Key` 单头）+ 空白 fail-closed，无分派**。

### 15.5 验收

- 单测：注册表 host 反查/预设 id 唯一性；适配器单 Key 形态（X-Api-Key 出站、无 App-Id 双头）+ synthesizeOnce OpenAI 分支；表单交互（选模板→createPersonalProvider→update providerRef；Key 保存→savePersonalProviderOverlay；试听→synthesizeOnce）。
- 门禁：typecheck / lint / architecture:check / test:drora 全绿；en-US 键集一致性测试把关双语。
- 实机：选「火山引擎」（卡自动建）→ 贴 Key → 选「湾湾小何」→ 试听出声；SiliconFlow 复用聊天卡 Key 直接出声。

### 15.6 审查修复批（2026-11-05 三路深审后收口，同日）

1. **TTS 播报路由凭据缓存**（high，与 ASR 对称）：`useVoiceAnnouncement` 的 `cloudApiKeyRef` 只随条目 providerRef/override 重解析——§15 内联贴 Key 不触发，播报路由恒 system（试听可用但播报静默降级）；反向 Key 撤除后回落不恢复（违 §9.9.4-L13）。修复=订阅 `onDidChange`（值等价不 bump），与合成段懒解析对齐；wiring 用例回退即红。
2. **火山语速映射**（§14.3 勘误落地）：`synthesizeVolcano` 此前 `speech_rate` 恒 0（丢弃 `u.rate`），补 rate 透传（播报腿与试听腿均接）。
3. **建卡防重**：`selectVendor` 增 in-flight 表（vendorId → Promise），快速连选不再各建一张同 host 卡。
4. **火山卡 ASR 死端**：命中模板但不含本能力的卡归自定义区可寻址；Select 值回退卡 id。
5. **布局回归预防**：语音供应商行改 `controlLayout="wide"`（选中项「厂商名（已连接）」超 default 192px 列，109719552/2b8fcb924 两次实机同根）。
6. **保存失败 fail-visible**：条目字段（engine/providerRef/model/voice/override）写失败补 toast；Key 行随卡切换 remount 清草稿（防跨卡错写）。
7. **试听 30s 超时**（AbortSignal.timeout）；ElevenLabs（无音色预设厂商）不再回落 OpenAI 通用音色 datalist；火山占位文案改「必选」语义；适配器凭据形态错误消息英文化（toast 直显双语一致）。
8. **遥测目录收口**：+8 动作（save_tts_provider/save_asr_provider/save_image_generation_provider/preview_tts/select_tts_vendor/select_asr_vendor/save_tts_vendor_key/save_asr_vendor_key）-3 死条目（save_tts_api_key/save_asr_api_key/save_image_generation_api_key）。
9. **未处置登记**：残留问题已于 2026-11-06 工作流批次全部修复（修法一览见 §15.7）——双卡同 host 标注：vendorOptions 命中卡选择式与 `selectVendor` 对齐（providerRef 卡优先），下拉「已连接/未配置 Key」标注描述的即实际会复用的卡；enabled 语义两口径：收口为运行时 fail-closed，禁用卡不出站（行为裁定，见 §15.7）；试听失败仅 status 码：非 2xx 响应体解析 `error.message`（截 500 字符）拼入错误消息，不含凭据；保留当前回显 meta：存量值 SelectItem 回显裸 id + 分组标签；ASR 入口竞态：连接解析按 `ProviderSettingsView.revision` 防护，晚到的旧响应不回写；火山凭据提示缺入口：补旧版/新版两个控制台地址；knip 失效 tag×2：两处 `@lintignore` 删除。唯一保留项：E2E 维持人工验收轨道（§8 先例）。

### 15.7 残留问题修复批（2026-11-06）

§15.6.9 未处置登记的收口批（三名修复员并行实施，修法逐项）：

- **双卡同 host 标注**：`VoiceVendorProviderRow` 的 vendorOptions 命中卡选择式与 `selectVendor` 对齐——先找 `providerId === providerRef` 且 host 命中的卡，找不到再取任一 host 命中卡（依赖数组补 providerRef），下拉「已连接/未配置 Key」标注描述的即实际会复用的卡。
- **enabled 语义收口（行为裁定）**：运行时解析 fail-closed——`useVoiceAnnouncement` / `useVoiceComposerEntry` 的连接解析对 `enabled:false` 卡与缺 Key 同路径返回 null，禁用卡不出站、出站自然回落（system/webSpeech）；与表单侧只列 enabled 卡的口径一致，亦合 §13 fail-closed 精神（依据 `ProviderSettingsProviderView.enabled` 为必填 boolean，`packages/provider/src/facades.ts:153`）。
- **试听失败细节**：`synthesizeOpenAiCompatible` 非 2xx 分支读响应文本（截 500 字符），JSON 解析成功则提取 `error.message ?? message ?? error` 拼入 `cloud tts request rejected: <status>`，解析失败回退纯 status；零日志、消息不含 apiKey/Authorization（隐私边界不变）。
- **保留当前回显**：TtsCapabilityForm 三处 Select（火山音色/SF 播报模型/SF 音色）的存量值 SelectItem 文本改裸 id（触发器回显真实值），外包「保留的当前值」分组标签（新键 `settings.modelCapability.vendor.keepCurrentGroup` 双语同批；旧键 `vendor.keepCurrent` 确认零消费后删除）。
- **连接解析竞态**：两处同型双路应用加 `ProviderSettingsView.revision` 防护（对齐 commitView 写法）——仅接受 revision ≥ 已应用最大值，同 revision 幂等放行、值等价保旧引用，effect 换代重置 ref；晚到的旧 getView 响应不回写已更新连接（回归用例：onDidChange 先推 revision 2 再放行晚到的 revision 1 响应，入口不复活）。
- **火山凭据提示**：双语提示补控制台入口（§15.9 裁剪后收敛为单一入口——新版 `console.volcengine.com/speech/new` 填单个 API Key；旧版 `speech/app` 句已随复合模式移除删除）。
- **knip 失效 tag×2**：`cloudTtsAdapter.ts`（`CloudTtsFetch`）与 `voicePersonas.ts`（`VoicePersonaPreset`）导出文档注释中的 `@lintignore` 删除——两类型均已真实消费，knip 复核两条 Unused tag 消失。
  门禁（修复员实跑）：`test:drora` 相关三套全绿（cloudTtsAdapter 22/22、voice 入口+wiring 32/32、model-capabilities 35/35）；typecheck / lint 0 errors；knip 两条 Unused tag 清除。

### 15.8 CORS 根治：桌面主进程厂商出站代理 + 复合头名修复（2026-11-06，用户裁定「代理根治」）

#### 背景

§15.6 试听修复批后用户实测火山试听仍报错：desktop renderer（dev origin `http://localhost:5174`，打包后 `file://` 同理）直连 `https://openspeech.bytedance.com/api/v3/tts/unidirectional` 被 Chromium CORS 预检拒绝——`Request header field x-api-key is not allowed by Access-Control-Allow-Headers in preflight response`。

#### 根因证据（2026-11-06 curl 实测，五探针矩阵）

火山端点预检响应的 `Access-Control-Allow-Headers` 白名单（实测原文）：

```
DNT,X-Mx-ReqToken,Keep-Alive,User-Agent,X-Requested-With,If-Modified-Since,Cache-Control,
Content-Type,Authorization,X-Api-App-Key,X-Api-Access-Key,X-Api-Request-Id,X-Api-Resource-Id,X-Api-Sequence
```

| 我方发送头 | 服务端解析？（假凭据探针） | 在 CORS 白名单？ | 结论 |
| --- | --- | --- | --- |
| `X-Api-Key`（§14.2 单 Key 模式） | 是（`45000010 Invalid X-Api-Key`） | **否** | 预检死，浏览器侧无替身头（`Authorization` 各形态探针均 `app key not found`） |
| `X-Api-App-Id`（§14.2 复合模式旧头名） | 是（进入 grant 查询） | **否** | 预检死；且头名本身是 bug（§14.2 勘误，白名单与官方文档均为 `X-Api-App-Key`） |
| `X-Api-App-Key`+`X-Api-Access-Key` | 是（`401 grant not found` = 进入正常鉴权流） | **是** | 复合模式改用此对即可浏览器直连通过预检（**复合模式已随 §15.9 用户裁定整体移除，两行仅存档**） |

结论：**单 API Key 只有 `X-Api-Key` 一个鉴权槽位且被火山 CORS 政策永久堵死**（服务端不认 `Authorization` 承载单 Key），浏览器 renderer 直连单 Key 形态不可修复；复合形态浏览器直连可行（头名勘误后）。

#### 裁定与设计（用户选「代理根治」：头名小改立刻做 + 桌面主进程代理）

允许出站 host 白名单单一出处：`packages/shared/src/contracts/voice.ts` `VOICE_VENDOR_PROXY_ALLOWED_HOSTS`（当前仅火山 `VOICE_VENDOR_HOST_VOLCANO`）；`cloudTtsAdapter.isVolcanoTtsEndpoint` 与 `voiceVendorRegistry` 火山 `matchHost` 均引用该命名常量（契约键单一出处）。未来厂商撞 CORS = 白名单加一项，renderer/main 两端自动生效。

事件顺序与所有者：

```
renderer (ui voiceVendorFetch 工厂)
  │ url host ∈ 白名单 且 platform.voiceVendorProxyFetch 存在（桌面）？
  │ ├─ 否 → 直连 fetch（现状路径，OpenAI 兼容族/非桌面不变）
  │ └─ 是 → ipcRenderer.invoke(VoiceVendorProxyFetch, {url, headers, body})
  │           │（AbortSignal 不跨 IPC：renderer race 调用方 signal，main 另有硬超时/上限）
  │           ▼
  │ desktop main（唯一所有者）：zod 校验载荷 → host 白名单 fail-closed → header 键过滤
  │   → net.fetch（60s 超时 + 响应 24MiB 上限）→ {ok, status, contentType, bodyBase64}
  │           ▼
  │ renderer 还原 ResponseLike（text=utf8 解码 / blob=bytes+contentType）→ 适配器零改动消费
  ▼
播放/试听链路不变（planner 排队、回落计数、toast 语义均不动）
```

- 通道：`PlatformChannels.VoiceVendorProxyFetch`（`drora:voice-vendor-proxy-fetch`）；载荷契约 `VoiceVendorProxyFetchRequest/Response` 与 zod schema 同在 `contracts/voice.ts`。body 走 JSON 文本、响应统一 base64（NDJSON 文本与 mp3 二进制都二进制安全）。
- `IPlatformService.voiceVendorProxyFetch?` 可选（Web/手机不实现，直连回退——浏览器 CORS 面现状不变，服务端代理 backlog）。
- main 侧硬边界：method 恒 POST、URL 必须 https 且 host ∈ 白名单、header 键仅 `content-type/authorization/x-api-*`、请求体 ≤ 64Ki 字符（zod `max` 按字符计，CJK JSON 至多 ~192KiB UTF-8 字节——TTS 句级载荷远小于闸，语义从宽）、响应 ≤ 24MiB（base64 字符）、60s 超时；校验失败 throw（renderer 还原为网络异常语义，经 IPC 错误剥壳不外泄通道名）。
- ASR 不入代理 v1：ASR 上传是 multipart FormData（二进制流），且其厂商族（OpenAI/Groq/SiliconFlow）CORS 友好现状可用；火山 ASR 是另一条产品线协议（§15.2 恒空）。
- 头名修复（独立 bug，与代理正交）：`synthesizeVolcano` 复合模式 `X-Api-App-Id` → `X-Api-App-Key`（证据见上表与官方文档）；代理与直连两路径均受益。**§15.9 注记：复合模式已整体移除，本项修复仅存档。**
- 施工冲突注记：本批实施期间并行修复会话（§15.7 收口方）在同一共享树写入，其 spec 将代理记为 backlog——以本节用户裁定为准回改（上文 §14.2）；其头名修复与头名勘误记录与本批一致，予以保留。

#### 验收

- 单测：复合头名断言更新（`X-Api-App-Key`。**§15.9 注记：现为「复合头必须不存在」的防回归断言**）；`voiceVendorFetch` 路由矩阵（白名单+桌面→代理、非白名单/无方法→直连、signal race、ResponseLike 还原）；main handler 纯逻辑（校验拒绝面、白名单、header 过滤、base64 还原）。
- 实机（用户）：新版单 API Key 火山卡试听出声；播报链路同样出声（复合模式已随 §15.9 移除，不再验收）。

### 15.9 旧版复合凭据模式移除（2026-11-06，用户裁定「不需要兼容旧的模式：AppID:Access Token 我们没有这种，所有的这种相关的代码都要清除」）

- **裁定**：火山凭据只支持新版控制台单 API Key（`X-Api-Key` 单头）；旧版 `AppID:Access Token` 复合形态（含冒号分派、`X-Api-App-Key`+`X-Api-Access-Key` 双头）属**有意裁剪**（用户确认手头无旧版凭据，双形态分支为无用复杂度）。背景：复合模式的浏览器直连价值已被 §15.8 桌面代理取代（单 Key 经代理出站），复合形态不再有任何可达收益。
- **清除面**：`cloudTtsAdapter` 删 `VolcanoCredential` 类型/`parseVolcanoCredentials` 冒号分派/复合双头分支（恒 `X-Api-Key` 单头 + 空白 fail-closed）；测试 VOLCANO_CONFIG 改单 Key、复合用例改单形态断言；i18n 双语提示删旧版控制台句（收敛为单一入口）；§14.2/§14.3/§14.4/§15.3/§15.7 同步收敛，头名勘误（`X-Api-App-Id`→`X-Api-App-Key`）仅存档不回滚记录。
- **不做**：冒号 Key 的容错提示（持旧版复合串的用户会收到厂商鉴权错误，由 fail-visible toast 自然暴露）；不需要迁移逻辑（无存量用户——功能未发行）。
- 验收：单测全绿（请求形状断言 `X-Api-Key`、空白 fail-closed）；i18n 双语只剩单 Key 提示。

## 16. 火山真流式播报：代理通道 chunk 化 + Web Audio 渐进播放（2026-11-06 立项，用户裁定「直接立项 B」）

### 16.1 背景与裁定

§15.8 代理落地后播报链路仍是「整流收集再播」（specs/voice-agent-integration.md §9.6.5 v1 整段 HTTP 批量）：长句首音延迟 = 整句合成时间（火山数秒）。业界三级形态（整段批量/分句流水线/端内真流式）中用户裁定直接立项**端内真流式**：合成服务边生成边吐音频分片，客户端边收边解码边播，首音延迟降至首个音频分片到达（~300-800ms）。范围裁定：**流式只做播报腿**（火山白名单代理路径）；试听腿保持整段（fail-visible + 30s 超时语义不变）；OpenAI 兼容族直连路径保持整段（body 无分片边界且 CORS 友好，价值低）；planner 句级排队/打断/权限段插入逻辑**零变化**（流式发生在句内合成-播放层）；§4.1「只播轮尾终态」裁决不动。

### 16.2 协议形状（契约单一出处 contracts/voice.ts + channels.ts）

三通道形态（对齐既有 UpdateReady 等推流先例，不用 MessagePort）：

- `VoiceVendorProxyStreamStart`（invoke，renderer → main）：载荷 = 既有 `VoiceVendorProxyFetchRequest`；返回 `{streamId}`。main 校验同 §15.8（白名单/https/header 过滤/上限），发起 `net.fetch` 并**逐行读 body**：每收一行 NDJSON（`{code, data(base64)}`）立即 `webContents.send(Chunk)` 推帧，不攒整流。
- `VoiceVendorProxyStreamChunk`（main → renderer 事件帧）：`{streamId, seq, kind: "data" | "done" | "error", base64Chunk?, status?, errorMessage?}`。`data` = 音频 base64 分片（NDJSON `data` 字段原样转发）；`done` = 合成结束（收到 `code 20000000` 或流 EOF）；`error` = 非 2xx（先收 header 判定，错误体预算式读取 ≤2048 字节、截 500 字符回传 `status + errorMessage`）/ 网络异常 / 上限违反（沿用 §15.8 64Ki 字符与 24MiB、60s 硬闸）/ main 校验失败。
- `VoiceVendorProxyStreamAbort`（invoke，renderer → main）：`{streamId}` → main abort 该请求并从 GC 表摘除。
- streamId 生命周期与 GC：main 侧 `Map<streamId, {abortController, terminalSent, seq}>`（terminal 帧发送后摘除，abort/超时经 abortController 收尾）；done/error 帧发送后摘除；abort 摘除；60s 超时摘除。renderer 侧 seq 单调校验（乱序/断号 fail-closed 按句 error）。

事件顺序与所有者：

```
planner(不变)            cloudTtsAdapter(句内)            desktop main                    火山
  │ speak(句N)             │ invoke(StreamStart)             │ 校验+net.fetch(POST)          │
  │                        │ ◀─ {streamId} ─────────────────│ ──── NDJSON 请求 ────────────▶│
  │                        │ ◀═ Chunk{data,b64片} ══════════│ ◀═ NDJSON 行(base64) ════════│
  │                        │   帧缓冲→攒批(~250ms)→decodeAudioData→schedule 播│ ◀═ 行 ═══════│
  │                        │ ◀═ Chunk{done} ════════════════│（EOF 即推 done，摘 GC 表）     │
  │ ◀ onDone(end) ─────────│   末节点 onended → settle("end")│                              │
  │ speak(句N+1) …          │ interrupt: Abort invoke + stop 全部 source + close ctx          │
```

### 16.3 播放器（ui/voice 新增，与整段路径并存）

- `voiceStreamingPlayback.ts`：注入式 deps（`createContext`/`decodeAudio`/`minBatchBytes` 可 fake，jsdom 可测）；分片 → base64→bytes → **mp3 帧边界缓冲**（跨片累积 + 帧头 `0xFFEx` 同步扫描 + 帧长切分——不做火山分片对齐假设，不对齐也能播）→ 攒够 ~250ms 等价字节再 `decodeAudioData` → `AudioBufferSourceNode` 链顺序 schedule（`nextStartTime` 单调推进）；interrupt = stop 全部已 schedule 节点 + close context + 上游 Abort。
- `cloudTtsAdapter` 火山分支：平台提供流式通道且 host ∈ 白名单 → 流式路径（`synthesizeVolcanoStreaming`）；否则回退整段（Web/手机/通道缺席零变化）。两路径共用回落计数/取消/cancel 全停语义；流式失败结算：**error 帧/上游失败在从未播出任何音频时 = 单句 error（回落计数照旧）；已播出后失败宽容播完已收部分（"end"，镜像整段截断宽容）；seq 断号恒硬失败（"error"，不归零回落计数）**。
- 试听腿 `synthesizeOnce` 零变化。

### 16.4 改造面清单

| 层 | 文件 | 内容 |
| --- | --- | --- |
| shared | contracts/voice.ts | 流式帧/Start/Abort 载荷类型 + zod schema + 流式 limits 常量 |
| shared | channels.ts | 三通道 + PlatformChannelMap 映射 |
| desktop main | voiceVendorProxy.ts（扩展） | 流式 handler（逐行推帧/GC 表/abort）；纯逻辑核心可注入测试 |
| desktop main | desktopMainIpcPlatform.ts | 三通道注册（chunk 通道 webContents.send 需 sender webContents） |
| desktop | preload/index.ts + globals.d.ts + desktopPlatform.ts | 桥方法与类型 |
| ui | voiceStreamingPlayback.ts（新） | mp3 帧缓冲 + Web Audio 渐进播放器 |
| ui | cloudTtsAdapter.ts | 火山分支流式路径 + 回退整段 |
| ui | useVoiceAnnouncement.ts | 流式通道经 deps 注入 adapter（platform 缺席回退不变） |
| 测试 | 各层 | shared schema / main handler（注入分片 fake：乱序/abort/非2xx error 帧/GC）/ 帧缓冲纯函数（手工帧序列）/ 播放器（fake deps）/ adapter 流式分支与回退 |

### 16.5 验收

- 单测：上述各层；adapter 流式失败 → 回落计数与整段路径等价（回退即红）。
- 实机（用户，需真实 Key）：长句播报首音显著提前（不再先沉默数秒）；打断即停（不残留尾音）；断网中句 → 句跳过与连败回落与现状一致；试听行为不变。
- 门禁：typecheck / lint / arch --changed（新通道登记）/ test:drora 全绿。
