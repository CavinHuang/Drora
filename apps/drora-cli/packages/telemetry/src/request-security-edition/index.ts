// 还原自发行 bundle（官方 4.0.0）：Resources/glm/zcode.cjs（sha256 0de95ddd65d7712a3beeccc8ee6de53ea0ce96338eb427e52b2717ba2f3afe19）
// recordRequestObservation @14078920；它用的 safeEnum／safeIdentifier／integer 是开源树 agent-trace-support.ts 已有的函数。
// 开源树（a4b444514）同路径文件是空函数，导出名沿用开源树。属性前缀随改名规则 8（原版 zcode.model_attempt.*，
// 与本仓其余 drora.model_attempt.* 属性同一处理）。分歧台账 92、specs/request-security-edition.md §8.4。
//
// 把客户端签名的观测写到当前 model attempt 的 span：签名结果写成属性，握手失败、验签被拒、进入 BYPASS 写成事件。
import type { ModelRequestObservation } from "@drora/contracts/model";
import { integer, safeEnum, safeIdentifier } from "../agent-trace-support.js";
import type { RequestObservationTarget } from "../request-observation-target.js";

export function recordRequestObservation(
  writer: RequestObservationTarget,
  observation: ModelRequestObservation,
): void {
  switch (observation.kind) {
    case "signed_sent":
      writer.setAttribute("drora.model_attempt.client_signing", "signed");
      return;
    case "unsigned_sent":
      writer.setAttribute("drora.model_attempt.client_signing", "unsigned");
      writer.setAttribute(
        "drora.model_attempt.client_signing_unsigned_reason",
        safeEnum(typeof observation.reason === "string" ? observation.reason : undefined),
      );
      return;
    case "request_failed_closed":
      writer.setAttribute("drora.model_attempt.client_signing", "failed");
      writer.setAttribute(
        "drora.model_attempt.client_signing_error_kind",
        safeEnum(typeof observation.errorKind === "string" ? observation.errorKind : undefined),
      );
      return;
    case "handshake_failed":
      writer.addEvent("client_signing_handshake_failed", {
        business_code: integer(typeof observation.businessCode === "number" ? observation.businessCode : undefined),
        error_kind: safeEnum(typeof observation.errorKind === "string" ? observation.errorKind : undefined),
        http_status: integer(typeof observation.httpStatus === "number" ? observation.httpStatus : undefined),
        reason: safeIdentifier(typeof observation.reason === "string" ? observation.reason : undefined),
      });
      return;
    case "verify_rejected":
      writer.addEvent("client_signing_verify_rejected", {
        reason: safeIdentifier(typeof observation.reason === "string" ? observation.reason : undefined),
        signed_attempt: integer(typeof observation.signedAttempt === "number" ? observation.signedAttempt : undefined),
      });
      return;
    case "bypass_entered":
      writer.addEvent("client_signing_bypass_entered");
  }
}
