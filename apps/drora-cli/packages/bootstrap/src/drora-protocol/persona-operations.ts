/**
 * Persona 无会话管理方法的协议处理函数（spec §4/§10、合同 §3/§4.1）。控制域由服务绑定：管理方法经
 * deps.personaControl 访问本 CLI 可信资料域，不接受客户端任意文件路径/dataRoot，不 session/create。
 *
 * 分歧台账 90：这些函数原先内联在 server-operations.ts 末尾，现原样外移；server.ts 的 case 分发不变。
 */
import {
  droraPersonaAllowLearningParamsSchema,
  droraPersonaAllowLearningResultSchema,
  droraPersonaForgetPreferenceParamsSchema,
  droraPersonaForgetPreferenceResultSchema,
  droraPersonaGetApplicationParamsSchema,
  droraPersonaGetApplicationResultSchema,
  droraPersonaGetCoreParamsSchema,
  droraPersonaGetCoreResultSchema,
  droraPersonaGetLearningOverviewParamsSchema,
  droraPersonaGetLearningOverviewResultSchema,
  droraPersonaGetOverviewParamsSchema,
  droraPersonaGetOverviewResultSchema,
  droraPersonaInitializeParamsSchema,
  droraPersonaInitializeResultSchema,
  droraPersonaListPreferencesParamsSchema,
  droraPersonaListPreferencesResultSchema,
  droraPersonaPrepareExportParamsSchema,
  droraPersonaPrepareExportResultSchema,
  droraPersonaPreviewParamsSchema,
  droraPersonaPreviewResultSchema,
  droraPersonaResetCoreParamsSchema,
  droraPersonaSavePreferenceParamsSchema,
  droraPersonaSavePreferenceResultSchema,
  droraPersonaSetPolicyParamsSchema,
  droraPersonaSetPolicyResultSchema,
  droraPersonaUpdateCoreParamsSchema,
  droraPersonaUpdateCoreResultSchema,
} from "@drora/shared";
import {
  ProtocolRequestError,
  parseParams,
  type DroraProtocolAgentServerContext,
} from "./server-types.js";

// ── Persona P0 无会话管理（spec §4/§10、合同 §3/§4.1）──
// 控制域由服务绑定：管理方法经 deps.personaControl（进程组合层注入的独立端口）访问
// 本 CLI 可信资料域，不接受客户端任意文件路径/dataRoot，也不 session/create、不生成
// 占位会话；上下文会话表只被 getPersonaApplication 只读寻址（当前 Runtime 的内存事实）。

export async function getPersonaOverviewOp(context: DroraProtocolAgentServerContext) {
  parseParams(droraPersonaGetOverviewParamsSchema, {});
  return droraPersonaGetOverviewResultSchema.parse(
    await requirePersonaControl(context).getPersonaOverview(),
  );
}

export async function initializePersonaOp(
  context: DroraProtocolAgentServerContext,
  params: unknown,
) {
  const input = parseParams(droraPersonaInitializeParamsSchema, params);
  return droraPersonaInitializeResultSchema.parse(
    await requirePersonaControl(context).initializePersona(input),
  );
}

export async function getPersonaCoreOp(context: DroraProtocolAgentServerContext, params: unknown) {
  parseParams(droraPersonaGetCoreParamsSchema, params);
  return droraPersonaGetCoreResultSchema.parse(
    await requirePersonaControl(context).getPersonaCore(),
  );
}

export async function updatePersonaCoreOp(
  context: DroraProtocolAgentServerContext,
  params: unknown,
) {
  const input = parseParams(droraPersonaUpdateCoreParamsSchema, params);
  return droraPersonaUpdateCoreResultSchema.parse(
    await requirePersonaControl(context).updatePersonaCore(input),
  );
}

export async function resetPersonaCoreOp(
  context: DroraProtocolAgentServerContext,
  params: unknown,
) {
  const input = parseParams(droraPersonaResetCoreParamsSchema, params);
  return droraPersonaUpdateCoreResultSchema.parse(
    await requirePersonaControl(context).resetPersonaCore(input),
  );
}

export async function previewPersonaOp(context: DroraProtocolAgentServerContext, params: unknown) {
  const input = parseParams(droraPersonaPreviewParamsSchema, params);
  return droraPersonaPreviewResultSchema.parse(
    await requirePersonaControl(context).previewPersona(input),
  );
}

// ── P1a 使用策略/交流默认/导出（合同 §1.2/§3/§4.2/§7）：与核心管理同走
// deps.personaControl 端口；错误码语义由服务层给出，wire 层 strict schema 只做形状校验。

export async function setPersonalPolicyOp(
  context: DroraProtocolAgentServerContext,
  params: unknown,
) {
  const input = parseParams(droraPersonaSetPolicyParamsSchema, params);
  return droraPersonaSetPolicyResultSchema.parse(
    await requirePersonaControl(context).setPersonalPolicy(input),
  );
}

export async function savePreferenceOp(context: DroraProtocolAgentServerContext, params: unknown) {
  const input = parseParams(droraPersonaSavePreferenceParamsSchema, params);
  return droraPersonaSavePreferenceResultSchema.parse(
    await requirePersonaControl(context).savePreference(input),
  );
}

export async function forgetPreferenceOp(
  context: DroraProtocolAgentServerContext,
  params: unknown,
) {
  const input = parseParams(droraPersonaForgetPreferenceParamsSchema, params);
  return droraPersonaForgetPreferenceResultSchema.parse(
    await requirePersonaControl(context).forgetPreference(input),
  );
}

export async function listPreferencesOp(context: DroraProtocolAgentServerContext, params: unknown) {
  parseParams(droraPersonaListPreferencesParamsSchema, params);
  const result = await requirePersonaControl(context).listPreferences();
  return droraPersonaListPreferencesResultSchema.parse(
    result.ok ? { ok: true, value: { preferences: result.value } } : result,
  );
}

export async function preparePersonaExportOp(
  context: DroraProtocolAgentServerContext,
  params: unknown,
) {
  parseParams(droraPersonaPrepareExportParamsSchema, params);
  return droraPersonaPrepareExportResultSchema.parse(
    await requirePersonaControl(context).preparePersonaExport(),
  );
}

// ── P1b 有限学习管理（合同 §3 allowLearningForKey＋读侧概览；spec §5/§8/§10）：
// 与 P1a 管理同走 deps.personaControl 端口；strict schema 与仓储行/服务组合结果逐键对齐。

export async function allowLearningForKeyOp(
  context: DroraProtocolAgentServerContext,
  params: unknown,
) {
  const input = parseParams(droraPersonaAllowLearningParamsSchema, params);
  return droraPersonaAllowLearningResultSchema.parse(
    await requirePersonaControl(context).allowLearningForKey(input),
  );
}

export async function getPersonaLearningOverviewOp(
  context: DroraProtocolAgentServerContext,
  params: unknown,
) {
  parseParams(droraPersonaGetLearningOverviewParamsSchema, params);
  return droraPersonaGetLearningOverviewResultSchema.parse(
    await requirePersonaControl(context).getPersonaLearningOverview(),
  );
}

/** 控制端口缺席（未装配）是 fail-closed 的 unsupported，不是存储故障（合同 §3）。 */
function requirePersonaControl(context: DroraProtocolAgentServerContext) {
  const personaControl = context.deps.personaControl;
  if (!personaControl) {
    throw new ProtocolRequestError(-32601, "persona control is not registered on this server");
  }
  return personaControl;
}

/**
 * 独立应用状态查询（合同 §3）：sessionId 寻址本进程驻留 Runtime，turnId 匹配最近
 * 结算记录才回答 applied/omitted；会话不存在、Runtime 无记录或 turnId 不匹配一律
 * not_available（不伪造冷历史）。不往旧 snapshot/delta/index 加字段。
 */
export async function getPersonaApplicationOp(
  context: DroraProtocolAgentServerContext,
  params: unknown,
) {
  const input = parseParams(droraPersonaGetApplicationParamsSchema, params);
  const record = context.sessions.get(input.sessionId);
  const runtime = record?.app.runtime;
  const status =
    typeof runtime?.getPersonaTurnApplication === "function"
      ? runtime.getPersonaTurnApplication({ turnId: input.turnId })
      : undefined;
  return droraPersonaGetApplicationResultSchema.parse(
    status ?? { status: "not_available" as const },
  );
}
