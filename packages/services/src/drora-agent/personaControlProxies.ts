/**
 * Persona 无会话管理代理的方法表（spec §10、合同 §3/§4.1）。走本机 CLI 控制连接，控制域由 CLI 服务
 * 绑定；P0/P1 不对手机/远端开放（UI 经 hello.capabilities.personaControlV1 判断）。
 *
 * 分歧台账 90：这些方法原先内联在 droraAgentService.ts 的服务对象里，现原样外移为可展开的方法表，
 * 服务对象里只留 `...createPersonaControlProxies(...)` 一行；行为与超时预算不变。
 */
import {
  droraProtocolMethods,
  droraPersonaAllowLearningResultSchema,
  droraPersonaForgetPreferenceResultSchema,
  droraPersonaGetApplicationParamsSchema,
  droraPersonaGetApplicationResultSchema,
  droraPersonaGetCoreResultSchema,
  droraPersonaGetLearningOverviewResultSchema,
  droraPersonaGetOverviewResultSchema,
  droraPersonaInitializeResultSchema,
  droraPersonaListPreferencesResultSchema,
  droraPersonaPrepareExportResultSchema,
  droraPersonaPreviewResultSchema,
  droraPersonaSavePreferenceResultSchema,
  droraPersonaSetPolicyResultSchema,
  droraPersonaUpdateCoreResultSchema,
} from "@drora/shared";
import type { DroraProtocolClient } from "./droraProtocolClient.js";
import type { DroraAgentSessionTarget } from "./droraAgent.js";

/** Persona 管理请求超时：管理域 store 预算 5s（合同 §2），30s 覆盖控制进程冷启动。 */
const PERSONA_MANAGEMENT_REQUEST_TIMEOUT_MS = 30_000;

export interface PersonaControlProxyDependencies {
  /** 本机 CLI 控制连接（无会话管理方法的通道）。 */
  getPersonaControlClient: () => Promise<DroraProtocolClient>;
  /** 会话级只读通道，只取 existing-only 语义（不为查询拉起新进程）。 */
  getReadOnlyClient: (
    params: DroraAgentSessionTarget,
    runtimePolicy: "existing-only",
  ) => Promise<DroraProtocolClient>;
}

export function createPersonaControlProxies(deps: PersonaControlProxyDependencies) {
  return {
    // ── Persona P0 无会话管理代理（spec §10、合同 §3/§4.1）──
    // 走本机 CLI 控制连接（getPersonaControlClient），控制域由 CLI 服务绑定；
    // P0/P1 不对手机/远端开放（UI 经 hello.capabilities.personaControlV1 判断）。

    async getPersonaOverview() {
      const client = await deps.getPersonaControlClient();
      return client.request(
        droraProtocolMethods.personaGetOverview,
        {},
        droraPersonaGetOverviewResultSchema,
        { timeoutMs: PERSONA_MANAGEMENT_REQUEST_TIMEOUT_MS },
      );
    },

    async initializePersona(params: { mutationId: string }) {
      const client = await deps.getPersonaControlClient();
      return client.request(
        droraProtocolMethods.personaInitialize,
        { mutationId: params.mutationId },
        droraPersonaInitializeResultSchema,
        { timeoutMs: PERSONA_MANAGEMENT_REQUEST_TIMEOUT_MS },
      );
    },

    async getPersonaCore() {
      const client = await deps.getPersonaControlClient();
      return client.request(
        droraProtocolMethods.personaGetCore,
        {},
        droraPersonaGetCoreResultSchema,
        { timeoutMs: PERSONA_MANAGEMENT_REQUEST_TIMEOUT_MS },
      );
    },

    async updatePersonaCore(params: {
      expectedRevision: number;
      patch: Record<string, unknown>;
      mutationId: string;
    }) {
      const client = await deps.getPersonaControlClient();
      return client.request(
        droraProtocolMethods.personaUpdateCore,
        params,
        droraPersonaUpdateCoreResultSchema,
        { timeoutMs: PERSONA_MANAGEMENT_REQUEST_TIMEOUT_MS },
      );
    },

    async resetPersonaCore(params: { expectedRevision: number; mutationId: string }) {
      const client = await deps.getPersonaControlClient();
      return client.request(
        droraProtocolMethods.personaResetCore,
        params,
        droraPersonaUpdateCoreResultSchema,
        { timeoutMs: PERSONA_MANAGEMENT_REQUEST_TIMEOUT_MS },
      );
    },

    async previewPersona(params: { draft: Record<string, unknown>; situationId?: string }) {
      const client = await deps.getPersonaControlClient();
      return client.request(
        droraProtocolMethods.personaPreview,
        params,
        droraPersonaPreviewResultSchema,
        { timeoutMs: PERSONA_MANAGEMENT_REQUEST_TIMEOUT_MS },
      );
    },

    // ── P1a 使用策略/交流默认/导出（合同 §1.2/§3/§4.2/§7）：同一控制连接代理，只透传 ──
    // P1b：setPersonalPolicy 透传 autoLearn patch（缺省不发明键）；allowLearningForKey 与
    // getPersonaLearningOverview 是合同 §3 的学习管理方法，同一无会话控制端口。

    async setPersonalPolicy(params: {
      expectedPolicyRevision: number;
      usePreferences: boolean;
      autoLearn?: boolean;
      mutationId: string;
    }) {
      const client = await deps.getPersonaControlClient();
      return client.request(
        droraProtocolMethods.personaSetPolicy,
        {
          expectedPolicyRevision: params.expectedPolicyRevision,
          usePreferences: params.usePreferences,
          // P1b patch 语义：缺省＝保持当前 autoLearn（wire strict 拒未知字段，可选键缺席即不发明）。
          ...(params.autoLearn === undefined ? {} : { autoLearn: params.autoLearn }),
          mutationId: params.mutationId,
        },
        droraPersonaSetPolicyResultSchema,
        { timeoutMs: PERSONA_MANAGEMENT_REQUEST_TIMEOUT_MS },
      );
    },

    async savePreference(params: {
      key: string;
      value: string;
      expectedRevision: number;
      mutationId: string;
    }) {
      const client = await deps.getPersonaControlClient();
      return client.request(
        droraProtocolMethods.personaSavePreference,
        params,
        droraPersonaSavePreferenceResultSchema,
        { timeoutMs: PERSONA_MANAGEMENT_REQUEST_TIMEOUT_MS },
      );
    },

    async forgetPreference(params: { key: string; expectedRevision: number; mutationId: string }) {
      const client = await deps.getPersonaControlClient();
      return client.request(
        droraProtocolMethods.personaForgetPreference,
        params,
        droraPersonaForgetPreferenceResultSchema,
        { timeoutMs: PERSONA_MANAGEMENT_REQUEST_TIMEOUT_MS },
      );
    },

    async listPreferences() {
      const client = await deps.getPersonaControlClient();
      return client.request(
        droraProtocolMethods.personaListPreferences,
        {},
        droraPersonaListPreferencesResultSchema,
        { timeoutMs: PERSONA_MANAGEMENT_REQUEST_TIMEOUT_MS },
      );
    },

    async preparePersonaExport() {
      const client = await deps.getPersonaControlClient();
      return client.request(
        droraProtocolMethods.personaPrepareExport,
        {},
        droraPersonaPrepareExportResultSchema,
        { timeoutMs: PERSONA_MANAGEMENT_REQUEST_TIMEOUT_MS },
      );
    },

    // ── P1b 有限学习管理（合同 §3 allowLearningForKey＋读侧概览；spec §5/§8/§10）──

    async allowLearningForKey(params: {
      key: string;
      expectedGeneration: number;
      mutationId: string;
    }) {
      const client = await deps.getPersonaControlClient();
      return client.request(
        droraProtocolMethods.personaAllowLearningForKey,
        params,
        droraPersonaAllowLearningResultSchema,
        { timeoutMs: PERSONA_MANAGEMENT_REQUEST_TIMEOUT_MS },
      );
    },

    async getPersonaLearningOverview() {
      const client = await deps.getPersonaControlClient();
      return client.request(
        droraProtocolMethods.personaGetLearningOverview,
        {},
        droraPersonaGetLearningOverviewResultSchema,
        { timeoutMs: PERSONA_MANAGEMENT_REQUEST_TIMEOUT_MS },
      );
    },

    // 独立应用状态查询（合同 §3）：随目标会话所在 CLI 连接代理，走会话级 read-only
    // 通道；重启后的会话由 CLI 如实回答 not_available，本层不补造历史。查询是观察者：
    // 用 existing-only（对齐 getWorkspaceRuntimeIdentity 先例），不为已死 CLI 拉起新进程
    // ——新进程必然 not_available，付出完整启动代价（偏好/Off-Peak/工作流同步）只为得到
    // 「未应用」无意义；无运行时按 runtime-unavailable 如实报错。
    async getPersonaApplication(params: DroraAgentSessionTarget & { turnId: string }) {
      const client = await deps.getReadOnlyClient(params, "existing-only");
      return client.request(
        droraProtocolMethods.personaGetApplication,
        droraPersonaGetApplicationParamsSchema.parse({
          sessionId: params.sessionId,
          turnId: params.turnId,
        }),
        droraPersonaGetApplicationResultSchema,
        { timeoutMs: PERSONA_MANAGEMENT_REQUEST_TIMEOUT_MS },
      );
    },
  };
}
