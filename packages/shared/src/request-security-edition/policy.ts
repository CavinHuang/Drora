// 还原自发行 bundle（官方 4.0.0）：Resources/glm/zcode.cjs（sha256 0de95ddd65d7712a3beeccc8ee6de53ea0ce96338eb427e52b2717ba2f3afe19）
// isRequestSecurityFailure @1130697、敏感头名单 @1130843；它依赖的签名失败原因读取 readClientSignatureFailureReason
// 在同目录的 client-signing.ts（台账 92 还原签名半边时落位，此前这个纯函数曾内联在这里）。hdt 原文：
// !!pdt(e) || t.some(n => ["VERIFY_APIKEY_EXPIRED", "VERIFY_SIGNATURE_INVALID", "3007"].includes(n ?? ""))。
// 开源树（a4b444514）同路径文件是恒返回空的端口桩；本文件是发行版真实现。分歧台账 88。
//
// 安全失败的三种错误码与两种原因文案逐项对原版：命中即让账号重试链接管（刷新运行时请求头后重发）。

import { readClientSignatureFailureReason } from "./client-signing.js";

const VERIFY_SIGNATURE_INVALID = "VERIFY_SIGNATURE_INVALID";
const VERIFY_APIKEY_EXPIRED = "VERIFY_APIKEY_EXPIRED";
const requestSecurityFailureCodes = [VERIFY_APIKEY_EXPIRED, VERIFY_SIGNATURE_INVALID, "3007"];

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
