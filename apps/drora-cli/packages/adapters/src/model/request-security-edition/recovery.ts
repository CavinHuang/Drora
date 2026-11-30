// 还原自发行 bundle（官方 4.0.0）：Resources/glm/zcode.cjs（sha256 0de95ddd65d7712a3beeccc8ee6de53ea0ce96338eb427e52b2717ba2f3afe19）
// isCaptchaRejection @4249420、CaptchaRequestRetry 紧随其后、readCaptchaVerifyParam 与空流 3007 createZcodePlanCaptchaEmptyStreamBusinessError
// @4250333。开源树（a4b444514）同路径文件是零重试的端口桩，导出名沿用开源树的端口名（RequestVerificationRetry 等），
// 类内的判定条件、原因枚举与文案逐项对原版。分歧台账 88、specs/request-security-edition.md §3。
//
// Start Plan 模型请求被网关以 3007 拒绝后只额外重试一次，且先以 captcha-retry 为由（Host 据此重新采集验证码）；
// 已用过、请求已取消、请求不支持刷新运行时请求头、非 Start Plan 账号、非 3007、或已被判定阻塞时都不重试。
import type { RequestVerificationReason } from "@drora/shared";
import { inspectProviderFailure } from "../failure-classifier.js";
import { ProviderBusinessError, type AiSdkProviderKind } from "../model-execution.js";
import type { AiSdkModelTextRequest, ResolvedAiSdkModel } from "../runner-runtime.js";

const CAPTCHA_REJECTION_CODE = "3007";
const captchaVerifyParamHeader = "x-aliyun-captcha-verify-param";
const captchaEmptyStreamMessage =
  "Captcha verification failed or the verify token was rejected.";

function isCaptchaRejection(error: unknown): boolean {
  return inspectProviderFailure(error).providerErrorCode === CAPTCHA_REJECTION_CODE;
}

function readCaptchaVerifyParam(headers: Record<string, string> | undefined): string | undefined {
  if (!headers) return undefined;
  const value = Object.entries(headers).find(
    ([name]) => name.toLowerCase() === captchaVerifyParamHeader,
  )?.[1]?.trim();
  return value && value.length > 0 ? value : undefined;
}

export class RequestVerificationRetry {
  private used = false;
  private pending = false;

  constructor(
    private readonly request: AiSdkModelTextRequest,
    private readonly model: ResolvedAiSdkModel,
  ) {}

  get extraAttempts(): number {
    return Number(this.used);
  }

  takeReason(): RequestVerificationReason {
    const reason: RequestVerificationReason = this.pending ? "captcha-retry" : "model-request";
    this.pending = false;
    return reason;
  }

  claim(error: unknown, blocked = false): boolean {
    if (
      blocked ||
      this.used ||
      this.request.abortSignal?.aborted ||
      !this.request.refreshRuntimeHeadersBeforeAttempt ||
      this.model.accountAccess?.mode !== "start-plan" ||
      !isCaptchaRejection(error)
    ) {
      return false;
    }
    this.used = true;
    this.pending = true;
    return true;
  }
}

export function isRequestVerificationRejection(error: unknown): boolean {
  return isCaptchaRejection(error);
}

export function createRequestVerificationEmptyStreamError(input: {
  accountMode?: string;
  headers: Record<string, string> | undefined;
  providerId: string;
  providerKind: AiSdkProviderKind;
}): ProviderBusinessError | undefined {
  if (
    input.providerKind === "openai-compatible" &&
    input.accountMode === "start-plan" &&
    readCaptchaVerifyParam(input.headers)
  ) {
    return new ProviderBusinessError({
      providerCode: CAPTCHA_REJECTION_CODE,
      providerId: input.providerId,
      providerKind: input.providerKind,
      providerMessage: captchaEmptyStreamMessage,
      responseStatus: 200,
      statusCode: 403,
    });
  }
  return undefined;
}
