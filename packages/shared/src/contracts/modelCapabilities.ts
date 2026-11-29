/**
 * 模型能力档案契约（specs/model-capabilities.md §3；F-1/F-3）。
 *
 * 契约键单一出处（AGENTS.md）：档案文件名、purpose 枚举、档案 schema 只在
 * shared/contracts 的本常量区定义一次；生产方（services 档案服务、Host 装配）与
 * 消费方（UI 设置表单）引用同一常量，禁止两处独立写字面量；改名任何一侧前先全链
 * grep 生产与消费。
 *
 * 分歧台账 83（2026-11-29）：`asr`、`tts` 两个用途随语音自研实现一并撤销，档案只剩
 * 「图像生成」。旧档案文件里残留的这两键由 schema 解析侧 strip（zod object 非严格
 * 对象默认丢弃未知键），不做迁移；旧 AppSettings 的 6 个 voice 键与语音凭据键不再读取，
 * 旧设置键由 appSettings schema 的 strip 语义在下次写盘时物理清除。
 * 此前 P7（specs/obsidian-vault-phase2-true-extraction.md §1-C11）已移除 decision-jev
 * 与 embedding 两个 purpose，处置方式相同。
 */

import { z } from "zod";

// ---------------------------------------------------------------------------
// 持久化位置键（F-1：单一文件 ~/.drora/v2/model_capabilities.json，存 getAppConfigDir()）
// ---------------------------------------------------------------------------

/** 档案持久化文件名（存 getAppConfigDir() = ~/.drora/v2/）。 */
export const MODEL_CAPABILITIES_FILE_NAME = "model_capabilities.json";

// ---------------------------------------------------------------------------
// purpose 枚举（台账 83 后固定一类，顺序即 UI 呈现顺序）
// ---------------------------------------------------------------------------

export const MODEL_CAPABILITY_PURPOSES = ["image-generation"] as const;

export type ModelCapabilityPurpose = (typeof MODEL_CAPABILITY_PURPOSES)[number];

// ---------------------------------------------------------------------------
// 档案 schema（spec §3.2：zod 在 shared 定义，services 持久化时校验）
// ---------------------------------------------------------------------------

/**
 * 档案文件 schema。非敏感字段（baseUrl、modelId、enabled）进档案文件明文；
 * apiKey 一律不进档案文件，只在官方供应商卡（provider_config）。
 *
 * - 条件必填（image-generation enabled 时 baseUrl/modelId 必填等）不在 schema
 *   展开——由消费方按 fail-closed 语义校验。
 */
export const modelCapabilitiesFileSchema = z.object({
  schemaVersion: z.literal(2),
  // 已撤销的 purpose（asr/tts/decision-jev/embedding）在旧档案文件里的残留键按未知键
  // strip（zod object 非严格对象默认透传丢弃），不做迁移映射（见文件头注记）。
  capabilities: z.object({
    // §13 引用式条目：供应商卡（官方模型管理）持有 baseUrl+apiKey，条目只存路由
    // （providerRef=providerId）与模型选择；baseUrlOverride 留空继承供应商卡
    // （手填覆盖优先，spec §13.4），网关分域名边缘用。
    "image-generation": z.object({
      enabled: z.boolean().default(false),
      providerRef: z.string().default(""), // enabled=true 时必填
      modelId: z.string().default(""), // enabled=true 时必填（如 cogview-4-flash、dall-e-3）
      baseUrlOverride: z.string().default(""),
    }),
  }),
  /**
   * 历史 v1 迁移标记（spec §3.3）。该迁移的源键全部是语音设置，随台账 83 撤销后不再
   * 执行；字段保留只为兼容已落盘的档案文件，服务不再改写它。
   */
  migratedFromLegacySettings: z.boolean().default(false),
  /** §13 供应商引用式迁移标记：true = 旧自含键已自动建卡并转 providerRef。 */
  migratedToProviderRef: z.boolean().default(false),
});

/** 档案文件（解析后；所有 default 已物化）。 */
export type ModelCapabilitiesFile = z.infer<typeof modelCapabilitiesFileSchema>;

/** 档案能力面（capabilities 子对象；UI 与消费方读的快照形状）。 */
export type ModelCapabilities = ModelCapabilitiesFile["capabilities"];

/** 全默认档案（文件缺失/损坏降级与迁移基线共用同一出处；所有字段显式物化）。 */
export function defaultModelCapabilitiesFile(): ModelCapabilitiesFile {
  return {
    schemaVersion: 2,
    capabilities: {
      "image-generation": { enabled: false, providerRef: "", modelId: "", baseUrlOverride: "" },
    },
    migratedFromLegacySettings: false,
    migratedToProviderRef: false,
  };
}

// ---------------------------------------------------------------------------
// update(patch) 补丁形状（spec §4：写路径唯一 update；浅合并到对应 purpose 条目）
// ---------------------------------------------------------------------------

/** 单条目浅合并补丁：字段缺省 = 不改动该字段。 */
export type ModelCapabilityEntriesPatch = {
  [K in ModelCapabilityPurpose]?: Partial<ModelCapabilities[K]>;
};

export interface ModelCapabilitiesUpdate {
  capabilities?: ModelCapabilityEntriesPatch;
}

// ---------------------------------------------------------------------------
// §13 迁移用旧凭据键（冻结字面量；迁移表唯一出处，不作为运行时凭据键导出）
// ---------------------------------------------------------------------------

/**
 * §13 前的自含凭据键（v1 档案时代，各 purpose 一键）。迁移器按条目 baseUrl 自动建
 * 供应商卡时把值导入卡片，随后删除这些键。语音两键随台账 83 撤销后不再迁移，也不主动
 * 删除（credentials.json 里的残留键无运行时读方）。
 */
export const MODEL_CAPABILITIES_LEGACY_CREDENTIAL_KEYS = {
  selfContained: {
    imageGeneration: "model-capabilities:image-generation:api-key",
  },
} as const;
