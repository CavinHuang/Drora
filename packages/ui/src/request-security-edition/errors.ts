// 还原自发行 bundle（官方 4.0.0）：app.asar!/out/renderer/assets/styles-D2WmIVpU.js
// （sha256 409394dc0d291b4a48c8db8761ed96ab744e733c17a56eb6373fa5e968cddf81）字符偏移 1347955–1348900。
// 开源树同路径文件是恒返回空的端口桩；导出面不变。被拒文案的五个子串、恢复动作、归属表、
// 弹层选择器与两条配置错误文案逐项对原版。分歧台账 88、specs/request-security-edition.md §3。
//
// 两个导出在发行包里被 tree-shake（开源树只有 import、没有使用），值不可恢复，保留开源桩值：
// REQUEST_VERIFICATION_REJECTED_MESSAGE、isRequestVerificationTerminalError。
import { droraProviderRuntimeHeadersErrorCode } from "@drora/shared";

export const REQUEST_VERIFICATION_REJECTED_MESSAGE = "";

export function resolveRequestVerificationBusinessCode(
  code: string | undefined,
  message: string | undefined,
): "3007" | undefined {
  return code === "3007" ||
    code === "CAPTCHA_VERIFY_FAILED" ||
    isRequestVerificationRejectedMessage(message)
    ? "3007"
    : undefined;
}

export function isRequestVerificationTerminalError(
  _error: { code?: string; message?: string } | null | undefined,
): boolean {
  return false;
}

/** 网关以各种措辞表达的「验证码没过」，都按 3007 处理。 */
export function isRequestVerificationRejectedMessage(message: string | undefined): boolean {
  if (!message?.trim()) return false;
  const lower = message.toLowerCase();
  return (
    message.includes("Captcha verification failed or the verify token was rejected.") ||
    message.includes("verify token was rejected") ||
    lower.includes("captcha verify failed") ||
    lower.includes("验证码校验失败") ||
    lower.includes("captcha verification failed")
  );
}

export const requestVerificationRecoveryAction = "retry-captcha";
export type RequestVerificationRecoveryAction = typeof requestVerificationRecoveryAction;

export const requestVerificationActionMessages = {
  "retry-captcha": "chat.error.action.retryCaptcha",
} as const;

export const requestVerificationErrorAttribution: {
  CAPTCHA_VERIFY_FAILED: { source: "provider"; reason: "auth_failed" };
} = { CAPTCHA_VERIFY_FAILED: { source: "provider", reason: "auth_failed" } };

export const requestVerificationClaimFailureMessageId = "manualClaimPlan.claim.failure.captcha";
export const additionalRequestModalSelectors: readonly string[] = [
  ".aliyunCaptcha-mask",
  ".aliyunCaptcha-window",
];

/** Host 回传的两种配置失败各有专属文案，其它错误不在此处理。 */
export function resolveRequestSecurityErrorMessageId(error: {
  code?: string;
  message?: string;
}): string | undefined {
  if (
    error.code === droraProviderRuntimeHeadersErrorCode.configNetwork ||
    error.message === "Request verification configuration read failed"
  ) {
    return "chat.configReadFailed";
  }
  if (error.message === "Request verification configuration is invalid") {
    return "chat.configInvalid";
  }
  return undefined;
}

export function isRequestVerificationConfigNetworkError(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  return !!(error && resolveRequestSecurityErrorMessageId(error) === "chat.configReadFailed");
}
