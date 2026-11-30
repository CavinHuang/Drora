// 还原自发行 bundle（官方 4.0.0）：Resources/glm/zcode.cjs（sha256 0de95ddd65d7712a3beeccc8ee6de53ea0ce96338eb427e52b2717ba2f3afe19）
// readRequestVerificationConfig 起于字符偏移 820386，常量与初始化段 cOr 在 821898；app.asar!/out/host/chunk-GGRJLJH3.js
// （sha256 004005656a44a21fa3d51e02bd63a73d465e26eca3ab0e78997bb4397908a179）637263–638740 为同一份源码的另一份产物。
// 导出名取自 zcode.cjs 的导出表（REQUEST_VERIFICATION_REQUIRED、requestVerificationReasons 等）。
// 开源树（a4b444514）同路径文件是恒返回空的端口桩；本文件是发行版真实现。分歧台账 88、specs/request-security-edition.md。
//
// 校验失败文案、错误码与阈值逐项对原版，不要改写：
// - 配置无效统一抛「Request verification configuration is invalid」。
// - 两个验证码头按小写比较、取值 trim；放行名单只有这两个头。

/** 服务端 configs.captcha 的原始形态（snake_case，随响应透传）。 */
export interface RequestVerificationClientCaptchaConfig {
  enabled?: boolean;
  skip_model_request?: boolean;
  region?: string;
  prefix?: string;
  sceneId?: string;
  [key: string]: unknown;
}

/** client/configs 响应里的 configs 段；本策略只读其中的 captcha。 */
export type RequestVerificationClientConfig =
  | {
      captcha?: RequestVerificationClientCaptchaConfig;
      [key: string]: unknown;
    }
  | null
  | undefined;

/** 读取后的校验配置：snake_case 的 skip_model_request 折成 skipModelRequest，其余字段原样。 */
export interface RequestVerificationConfig {
  enabled?: boolean;
  skipModelRequest?: boolean;
  region?: string;
  prefix?: string;
  sceneId?: string;
  [key: string]: unknown;
}

/** 一次校验的凭证：验证码参数，以及配置带 region 时的区域头。 */
export interface RequestVerificationProof {
  captchaVerifyParam: string;
  captchaRegion?: string;
}

export const requestVerificationReasons = ["model-request", "captcha-retry"] as const;
export type RequestVerificationReason = (typeof requestVerificationReasons)[number];
export const requestVerificationTimeoutMessage =
  "Captcha verification request timed out. Please send your message again.";
export const REQUEST_VERIFICATION_REQUIRED = "coding_plan_security_verification_required";

const requestVerificationHeaderNames = [
  "X-Aliyun-Captcha-Verify-Param",
  "X-Aliyun-Captcha-Verify-Region",
];

export function readRequestVerificationConfig(
  configs: RequestVerificationClientConfig | null | undefined,
): RequestVerificationConfig | null {
  const captcha = configs?.captcha;
  if (!captcha) return null;
  const { skip_model_request: skipModelRequest, ...rest } = captcha;
  return {
    ...rest,
    ...(typeof skipModelRequest === "boolean" ? { skipModelRequest } : {}),
  };
}

export function readValidatedRequestVerificationConfig(
  configs: RequestVerificationClientConfig | null | undefined,
): RequestVerificationConfig | null {
  const captcha = configs?.captcha;
  const config = readRequestVerificationConfig(configs);
  if (
    !captcha ||
    typeof captcha !== "object" ||
    Array.isArray(captcha) ||
    (captcha.enabled !== undefined && typeof captcha.enabled !== "boolean") ||
    (captcha.skip_model_request !== undefined && typeof captcha.skip_model_request !== "boolean") ||
    (config?.enabled !== false &&
      config?.skipModelRequest !== true &&
      ![config?.region, config?.prefix, config?.sceneId].every(
        (field) => typeof field === "string" && field.trim().length > 0,
      ))
  ) {
    throw new Error("Request verification configuration is invalid");
  }
  return config;
}

export function requestVerificationClaimHeaders(
  proof: RequestVerificationProof,
): Record<string, string> {
  return {
    "X-Aliyun-Captcha-Verify-Param": proof.captchaVerifyParam,
    ...(proof.captchaRegion ? { "X-Aliyun-Captcha-Verify-Region": proof.captchaRegion } : {}),
  };
}

export function withoutRequestVerificationHeaders(
  headers: Record<string, string> | undefined,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers ?? {}).filter(
      ([name]) =>
        !requestVerificationHeaderNames.some(
          (candidate) => candidate.toLowerCase() === name.toLowerCase(),
        ),
    ),
  );
}

export function allowRequestVerificationHeaders(
  headers: Record<string, string>,
): Record<string, string> {
  const allowed: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    const canonical = requestVerificationHeaderNames.find(
      (candidate) => candidate.toLowerCase() === name.trim().toLowerCase(),
    );
    if (canonical && value.trim()) allowed[canonical] = value.trim();
  }
  return allowed;
}

export function requiresRequestVerification(
  access: { mode: string } | undefined,
  config?: RequestVerificationConfig | null,
): boolean {
  return (
    access?.mode === "start-plan" && config?.enabled !== false && config?.skipModelRequest !== true
  );
}

export function isRequestVerificationMessage(message: string): boolean {
  return message.includes("请完成安全验证") || /security verification/i.test(message);
}

export function summarizeRequestVerificationHeaders(
  headers: Record<string, string>,
): Record<string, unknown> {
  const name = Object.keys(headers).find(
    (candidate) => candidate.toLowerCase() === "x-aliyun-captcha-verify-param",
  );
  const param = name ? (headers[name]?.trim() ?? "") : "";
  return { hasCaptchaVerifyParam: param.length > 0, captchaParamLength: param.length };
}

export function requestVerificationDiagnostics(
  input: Record<string, unknown>,
): Record<string, unknown> {
  return {
    hasCaptchaVerifyParam: input.hasCaptchaVerifyParam === true,
    captchaParamLength: input.captchaParamLength ?? 0,
  };
}

export const requestVerificationInteractionAvailable = true;
