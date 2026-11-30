// 还原自发行 bundle（官方 4.0.0）：app.asar!/out/renderer/assets/styles-D2WmIVpU.js
// （sha256 409394dc0d291b4a48c8db8761ed96ab744e733c17a56eb6373fa5e968cddf81）
// runRequestVerificationParityAssertions @7024476（断言名 captcha:exact-provider）。
// 开源树同路径文件恒返回空数组；导出面不变。分歧台账 88、specs/request-security-edition.md §2.1。
import { BUILTIN_MODEL_PROVIDER_IDS } from "@drora/shared";
import { resolveRequestVerificationProviderId } from "./aliyunCaptchaVerification.js";

function assertParity(condition: boolean, name: string, assertions: string[]): void {
  if (!condition) {
    throw new Error(`conversation telemetry parity state assertion failed: ${name}`);
  }
  assertions.push(name);
}

export function runRequestVerificationParityAssertions(): string[] {
  const assertions: string[] = [];
  assertParity(
    resolveRequestVerificationProviderId({
      taskMeta: { model: `${BUILTIN_MODEL_PROVIDER_IDS.zaiStartPlan}/glm-5.2` },
    }) === BUILTIN_MODEL_PROVIDER_IDS.zaiStartPlan,
    "captcha:exact-provider",
    assertions,
  );
  return assertions;
}
