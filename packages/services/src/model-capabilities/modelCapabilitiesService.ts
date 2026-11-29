/**
 * 模型能力档案服务（specs/model-capabilities.md §4 唯一所有者；§13 供应商引用式重构）。
 *
 * v2（§13）：image-generation 条目为路由表形态（providerRef 指向官方供应商卡，
 * baseUrl+apiKey 归 provider_config.json 单点持有）；档案不存凭据。
 * 分歧台账 83（2026-11-29）：asr/tts 两用途随语音自研实现撤销，档案只剩图像生成；
 * 此前 P7 已移除 Jev 决策与本地语义嵌入两节点。已撤销用途在旧档案文件里的残留键
 * 由 schema 解析侧 strip。
 *
 * 迁移链（读取层升级，幂等标记）：
 * - migratedFromLegacySettings（§3.3 v1 迁移）：源键全部是语音设置，随台账 83 撤销后
 *   不再执行；字段保留只为兼容已落盘的档案文件。
 * - migratedToProviderRef（§13 v2 迁移）：v1 自含条目（baseUrl+独立凭据键）→ 自动建
 *   供应商卡 + providerRef。
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  MODEL_CAPABILITIES_FILE_NAME,
  defaultModelCapabilitiesFile,
  modelCapabilitiesFileSchema,
  type ModelCapabilities,
  type ModelCapabilitiesFile,
  type ModelCapabilityEntriesPatch,
  type ModelCapabilitiesUpdate,
} from "@drora/shared";
import { atomicWritePrivateTextFile, backupCorruptFile, withFileLock } from "@drora/shared/node";
import { createCredentialService } from "../credential/credentialService.js";
import type { ICredentialService } from "../credential/credential.js";
import { createServiceLogger } from "../logger/serviceLogger.js";
import { getAppConfigDir } from "../paths.js";
import type { IModelCapabilitiesService } from "./contract.js";
import {
  upgradeV1FileToV2,
  migrateSelfContainedEntries,
  deleteSelfContainedCredentialKeys,
  type ProviderCardCreator,
} from "./providerRefMigration.js";

const logger = createServiceLogger("modelCapabilities");

interface FileReadResult {
  file: ModelCapabilitiesFile | null;
  backupPath?: string;
}

function getErrorCodeSafe(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

/** 读档案并按 §3.2 校验；损坏文件按内容确定性备份后降级（MC-1），绝不向上抛解析错。 */
async function readModelCapabilitiesFile(filePath: string): Promise<FileReadResult> {
  let raw: string;
  try {
    raw = await readFile(filePath, "utf-8");
  } catch (error) {
    if (getErrorCodeSafe(error) === "ENOENT") return { file: null };
    throw error;
  }
  try {
    const parsedUnknown: unknown = JSON.parse(raw);
    // v1 档案（schemaVersion:1，自含 baseUrl 形态）读取层直接升级为 v2 路由表形态；
    // §13 迁移器随后按需补建供应商卡（见 initialize 的 migratedToProviderRef 段）。
    const upgraded = upgradeV1FileToV2(parsedUnknown);
    const parsed = modelCapabilitiesFileSchema.parse(upgraded);
    return { file: parsed };
  } catch (error) {
    // 坏 JSON/坏 schema：备份证据后降级全默认，下一轮 update 原子替换原文件。
    const backupPath = await backupCorruptFile(filePath).catch(() => undefined);
    logger.warn(undefined, "model capabilities file corrupt; degrading to defaults", {
      filePath,
      backupPath,
      error: error instanceof Error ? error.message : String(error),
    });
    return { file: null, backupPath };
  }
}

/** capabilities 浅合并：逐 purpose 条目浅覆盖，缺省条目/字段不动（逐条显式展开保类型精确）。 */
function applyCapabilityPatch(
  base: ModelCapabilities,
  patch: ModelCapabilityEntriesPatch | undefined,
): ModelCapabilities {
  if (!patch) return base;
  return {
    ...base,
    ...(patch["image-generation"] !== undefined
      ? { "image-generation": { ...base["image-generation"], ...patch["image-generation"] } }
      : {}),
  };
}

export interface ModelCapabilitiesServiceDependencies {
  /** 缺省自建无状态实例（同一加密文件；生产注入与装配共享实例更优，测试注入假实现）。 */
  credentialService?: Pick<ICredentialService, "load" | "save" | "delete">;
  /**
   * §13 迁移器（可选注入）：按 v1 自含条目的 baseUrl 在官方模型管理自动建
   * 自定义供应商卡并返回 providerId。生产由 Host 装配注入（走 providerSettings
   * facade 公开入口）；缺席（测试桩/远端 Host）时跳过 §13 迁移，条目保持空
   * 路由形态（fail-closed），UI 重选供应商即恢复。
   */
  createProviderCard?: (input: {
    name: string;
    baseUrl: string;
    apiKey: string;
  }) => Promise<string>;
}

export function createModelCapabilitiesService(
  dependencies: ModelCapabilitiesServiceDependencies,
): IModelCapabilitiesService {
  const credentialService = dependencies.credentialService ?? createCredentialService();
  const filePath = join(getAppConfigDir(), MODEL_CAPABILITIES_FILE_NAME);
  const listeners = new Set<(snapshot: ModelCapabilitiesFile) => void>();
  let current: ModelCapabilitiesFile = defaultModelCapabilitiesFile();
  let ready: Promise<void> | null = null;
  // §13 late-bind 建卡器（Host 装配回填；构造注入受时序限制不可行，见契约注释）。
  let attachedCreator: ProviderCardCreator | undefined = dependencies.createProviderCard;

  async function persist(file: ModelCapabilitiesFile): Promise<void> {
    await atomicWritePrivateTextFile(filePath, `${JSON.stringify(file, null, 2)}\n`);
  }

  /**
   * 首次初始化：读档案（缺失/损坏 → 全默认；v1 → 读取层升级）→ §13 迁移未完成则执行。
   * 迁移任何异常都按降级处理，不阻断读路径。
   */
  async function initialize(): Promise<void> {
    const { file } = await readModelCapabilitiesFile(filePath);
    const base = file ?? defaultModelCapabilitiesFile();
    if (base.migratedToProviderRef !== true) {
      // §13 迁移：v1 自含条目（baseUrl 有值且旧凭据键有值）→ 自动建供应商卡 +
      // 条目转 providerRef。迁移器缺席（测试桩/远端 Host）时跳过，条目保持升级后的
      // 空路由形态（fail-closed，不出站），用户在 UI 重选供应商即可。
      const createProviderCard = attachedCreator;
      if (createProviderCard) {
        try {
          const { file: migrated, createdProviderIds } = await migrateSelfContainedEntries({
            base,
            credentialService,
            createProviderCard,
          });
          let markerPersisted = false;
          try {
            await persist(migrated);
            markerPersisted = true;
          } catch (error) {
            logger.warn(undefined, "provider-ref migration persist failed; retry next launch", {
              error: error instanceof Error ? error.message : String(error),
            });
          }
          if (markerPersisted) {
            await deleteSelfContainedCredentialKeys(credentialService, createdProviderIds.size > 0);
            base.capabilities = migrated.capabilities;
            base.migratedToProviderRef = true;
            current = base;
            return;
          }
        } catch (error) {
          logger.warn(undefined, "provider-ref migration degraded; entries stay empty", {
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      // 未迁移或迁移失败：仍以升级后的档案服务（标记保持 false，下次启动重试）。
      base.migratedToProviderRef = false;
    }
    current = base;
  }

  async function ensureReady(): Promise<void> {
    if (ready === null) {
      ready = initialize().catch((error) => {
        logger.warn(undefined, "model capabilities initialization degraded", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }
    await ready;
  }

  // 本域已无运行时自含凭据键（image-generation 走官方供应商卡，§13）。

  function notify(): void {
    for (const listener of listeners) {
      try {
        listener(current);
      } catch (error) {
        logger.warn(undefined, "model capabilities listener failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  return {
    async get(): Promise<ModelCapabilitiesFile> {
      await ensureReady();
      // 文件是唯一事实源：每次读重读盘（多窗口 Host 并发写后不服务陈旧快照）。
      const { file } = await readModelCapabilitiesFile(filePath);
      current = file ?? current;
      return structuredClone(current);
    },

    async update(params: ModelCapabilitiesUpdate): Promise<ModelCapabilitiesFile> {
      await ensureReady();
      // 文件锁内重读-合并-写盘：多窗口 Host 并发 update 不丢对方字段。
      const next = await withFileLock(filePath, async () => {
        const { file } = await readModelCapabilitiesFile(filePath);
        const base = file ?? current;
        const merged = modelCapabilitiesFileSchema.parse({
          schemaVersion: 2,
          capabilities: applyCapabilityPatch(base.capabilities, params.capabilities),
          migratedFromLegacySettings: base.migratedFromLegacySettings,
          migratedToProviderRef: base.migratedToProviderRef,
        });
        await persist(merged);
        return merged;
      });
      current = next;
      // update 只有条目浅合并 + 落盘 + 广播（本域无自含凭据键）。
      notify();
      return structuredClone(current);
    },

    attachProviderCardCreator(
      creator: (input: { name: string; baseUrl: string; apiKey: string }) => Promise<string>,
    ): void {
      attachedCreator = creator as ProviderCardCreator;
    },

    onDidChange(listener: (snapshot: ModelCapabilitiesFile) => void): { dispose(): void } {
      listeners.add(listener);
      return {
        dispose(): void {
          listeners.delete(listener);
        },
      };
    },
  };
}
