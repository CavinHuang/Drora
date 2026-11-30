/**
 * Runtime 侧的 Persona 轮内捕获编排与应用状态查询口（spec §6、切片 C）。
 *
 * 分歧台账 90：两个函数原先内联在 turn-loop.ts，现原样外移（签名不变，仍以 AgentRuntimeInternal 为
 * this）；turn-loop.ts 只留一行调用，methods/index.ts 从本文件挂查询口。
 */
import type { PersonaTurnApplicationQuery } from "../../persona/index.js";
import { throwIfTurnAborted } from "../helpers/index.js";
import type { AgentRuntimeInternal } from "../internal.js";
import type { RegularTurnLoopState } from "./turn-loop-state.js";

/**
 * P0a 轮内人格捕获编排（spec §6）：资格已在 admission 同步冻结；这里只在首个合格主请求前
 * 通过可选端口捕获一次，结果整轮冻结——重试、工具续跑、输出 token continuation 与同轮
 * compact 后的主请求都复用同一值，不重新捕获。端口缺席即功能关闭，保持原请求路径。
 * 取消沿原 AbortSignal 路径传播，不能被转换成 omitted 后继续请求；人格故障只降级扩展，
 * 此处不存在原 session/provider 错误，不会吞掉它们。生产服务与执行许可门属于后续切片，
 * 该编排届时由独立 Persona 服务模块承接。
 */
export async function capturePersonaContributionForTurn(
  this: AgentRuntimeInternal,
  state: RegularTurnLoopState,
): Promise<void> {
  if (state.personaCaptureSettled || state.modelStepCount !== 0) return;
  // 捕获机会一次性结算：omitted 后同轮迟到结果不再生效，同一轮不会突然出现另一个身份。
  state.personaCaptureSettled = true;
  const port = this.personaCapturePort;
  if (!port || !state.personaMainRequestEligible) return;
  try {
    const outcome = await port.captureContribution({
      sessionId: this.sessionId,
      signal: state.turnAbortSignal,
      turnId: state.turnId,
    });
    if (outcome.status === "applied") {
      state.personaContribution = outcome.contribution;
      // 结算事实入 Runtime 内存记录（切片 C 查询口）；只描述本存活 Runtime，重启即消失。
      this.personaTurnApplication = { status: "applied", turnId: state.turnId };
      this.logger?.info("Persona contribution captured for turn", {
        coreRevision: outcome.contribution.coreRevision,
        event: "persona.capture.applied",
        module: "core.runtime",
        status: "completed",
        turnId: state.turnId,
      });
    } else if (outcome.status === "cancelled") {
      // spec §6「不能将 cancelled 当 omitted 继续请求」：cancelled 不落任何应用记录、
      // 不冒充省略。信号已中止时由下方 throwIfTurnAborted 穿出原取消路径（轮次被取消，
      // 查询口对取消轮如实 not_available）；端口在信号未中止时自行判 cancelled（仅非
      // 生产端口会出现）时，本轮按无贡献继续、查询口 not_available，不伪造省略事实。
      this.logger?.info("Persona capture cancelled for turn", {
        event: "persona.capture.cancelled",
        module: "core.runtime",
        status: "completed",
        turnId: state.turnId,
      });
    } else {
      // 端口明确省略：结算事实（含省略原因）入 Runtime 内存记录（切片 C 查询口）。
      this.personaTurnApplication = {
        status: "omitted",
        turnId: state.turnId,
        ...(outcome.reason ? { reason: outcome.reason } : {}),
      };
      this.logger?.info("Persona contribution not applied for turn", {
        event: "persona.capture.omitted",
        ...(outcome.reason ? { reason: outcome.reason } : {}),
        captureStatus: outcome.status,
        module: "core.runtime",
        status: "completed",
        turnId: state.turnId,
      });
    }
  } catch (error) {
    this.logger?.warn("Persona capture failed; omitting contribution for this turn", {
      errorMessage: error instanceof Error ? error.message : String(error),
      event: "persona.capture.failed",
      module: "core.runtime",
      status: "failed",
      turnId: state.turnId,
    });
    // 端口抛错＝本轮执行过且贡献已省略：如实落 omitted（原因未知），查询口不再把
    // 「执行过且省略」的轮误报成 not_available（合同 §3 三态）。signal 已中止时不落
    // 记录：取消不伪装成省略（spec §6），交还下方 throwIfTurnAborted 穿出原取消路径。
    if (!state.turnAbortSignal.aborted) {
      this.personaTurnApplication = { status: "omitted", turnId: state.turnId };
    }
  }
  // 信号在捕获等待期间中止时取消必须穿出，交还原轮次取消路径。
  throwIfTurnAborted(state.turnAbortSignal);
}

/**
 * 切片 C 应用状态查询口（合同 §3 getPersonaApplication 的 Runtime 侧事实）：
 * 只回喂当前存活 Runtime 的最近结算记录；turnId 不匹配或重启后无记录一律
 * not_available，不伪造冷历史。独立查询方法，不进旧 snapshot/delta/index。
 */
export function getPersonaTurnApplication(
  this: AgentRuntimeInternal,
  input: { turnId: string },
): PersonaTurnApplicationQuery {
  const settled = this.personaTurnApplication;
  if (!settled || settled.turnId !== input.turnId) {
    return { status: "not_available" };
  }
  return settled;
}
