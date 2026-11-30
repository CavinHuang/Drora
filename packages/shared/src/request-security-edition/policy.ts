// 还原自发行 bundle（官方 4.0.0）：Resources/glm/zcode.cjs（sha256 0de95ddd65d7712a3beeccc8ee6de53ea0ce96338eb427e52b2717ba2f3afe19）
// isRequestSecurityFailure @1130697、敏感头名单 @1130843；它依赖的签名失败原因读取 readClientSignatureFailureReason @1129648
// 位于客户端签名模块，签名模块本体不在本次还原范围（specs/request-security-edition.md §2.2），这里只带回这个纯函数。
// 开源树（a4b444514）同路径文件是恒返回空的端口桩；本文件是发行版真实现。分歧台账 88。
//
// 安全失败的三种错误码与两种原因文案逐项对原版：命中即让账号重试链接管（刷新运行时请求头后重发）。

const VERIFY_SIGNATURE_INVALID = "VERIFY_SIGNATURE_INVALID";
const VERIFY_APIKEY_EXPIRED = "VERIFY_APIKEY_EXPIRED";
const requestSecurityFailureCodes = [VERIFY_APIKEY_EXPIRED, VERIFY_SIGNATURE_INVALID, "3007"];

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function readClientSignatureFailureReason(body: unknown): string | undefined {
  const envelope = asRecord(body);
  if (!envelope) return undefined;
  const data = asRecord(envelope.data);
  const error = asRecord(envelope.error);
  const reason = [envelope.msg, envelope.reason, data?.reason, error?.reason, error?.message].find(
    (candidate) => candidate === VERIFY_SIGNATURE_INVALID || candidate === VERIFY_APIKEY_EXPIRED,
  );
  return typeof reason === "string" ? reason : undefined;
}

export const requestSecuritySensitiveHeaders: readonly string[] = [
  "x-client-sig",
  "x-client-pow",
  "x-aliyun-captcha-verify-param",
];

export function isRequestSecurityFailure(
  body: unknown,
  codes: readonly (string | undefined)[],
): boolean {
  return (
    !!readClientSignatureFailureReason(body) ||
    codes.some((code) => requestSecurityFailureCodes.includes(code ?? ""))
  );
}
