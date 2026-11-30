import { describe, expect, it, vi } from "vitest";
import { APICallError } from "@ai-sdk/provider";
import { AccountRequestRetry } from "../src/model/account-request-retry.js";
import { ProviderBusinessError } from "../src/model/model-execution.js";
import {
  createRequestVerificationEmptyStreamError,
  isRequestVerificationRejection,
  RequestVerificationRetry,
} from "../src/model/request-security-edition/recovery.js";
import type { AiSdkModelTextRequest, ResolvedAiSdkModel } from "../src/model/runner-runtime.js";

// 请求安全版（Start Plan 请求校验）CLI 重试半边的行为（分歧台账 88、specs/request-security-edition.md §7.4）：
// 3007 且 Start Plan 且请求支持刷新运行时请求头时，只额外重试一次，先以 captcha-retry 为由。
const captchaRejected = new ProviderBusinessError({
  providerCode: "3007",
  providerId: "account:zai-start-plan",
  providerKind: "openai-compatible",
  providerMessage: "captcha verify failed",
  responseStatus: 403,
  statusCode: 403,
});

/** mode 传 null 表示没有 accountAccess；refresh 传 null 表示请求不支持刷新运行时请求头。 */
function fixture(
  mode: string | null = "start-plan",
  refresh: unknown = vi.fn(async () => ({ headersApplied: true })),
) {
  const request = (refresh === null ? {} : { refreshRuntimeHeadersBeforeAttempt: refresh }) as unknown as AiSdkModelTextRequest;
  const model = { accountAccess: mode === null ? undefined : { mode } } as ResolvedAiSdkModel;
  const verification = new RequestVerificationRetry(request, model);
  const retry = new AccountRequestRetry(request, model);
  return { request, verification, retry };
}

describe("RequestVerificationRetry", () => {
  it("3007 且 Start Plan 且可刷新：恰好认领一次，原因先 captcha-retry 再回到 model-request", () => {
    const { verification } = fixture();
    expect(verification.takeReason()).toBe("model-request");
    expect(verification.extraAttempts).toBe(0);
    expect(verification.claim(captchaRejected)).toBe(true);
    expect(verification.extraAttempts).toBe(1);
    expect(verification.takeReason()).toBe("captcha-retry");
    expect(verification.takeReason()).toBe("model-request");
    // 同一次请求里不会再认领第二次。
    expect(verification.claim(captchaRejected)).toBe(false);
    expect(verification.extraAttempts).toBe(1);
  });

  it("已阻塞、已取消、请求不支持刷新运行时请求头时都不重试", () => {
    expect(fixture().verification.claim(captchaRejected, true)).toBe(false);

    const cancelled = fixture();
    const controller = new AbortController();
    cancelled.request.abortSignal = controller.signal;
    controller.abort();
    expect(cancelled.verification.claim(captchaRejected)).toBe(false);

    const noRefresh = fixture("start-plan", null);
    expect(noRefresh.verification.claim(captchaRejected)).toBe(false);
  });

  it.each([null, "individual-coding-plan", "team-coding-plan", "off-peak", "highspeed"])(
    "非 Start Plan 账号（%s）不因 3007 重试",
    (mode) => {
      expect(fixture(mode).verification.claim(captchaRejected)).toBe(false);
    },
  );

  it("非 3007 的业务错误与普通网络错误都不重试", () => {
    const { verification } = fixture();
    expect(
      verification.claim(
        new ProviderBusinessError({
          providerCode: "1005",
          providerId: "account:zai-start-plan",
          providerKind: "openai-compatible",
        }),
      ),
    ).toBe(false);
    expect(
      verification.claim(
        new APICallError({
          message: "boom",
          statusCode: 500,
          url: "https://model.test",
          requestBodyValues: {},
        }),
      ),
    ).toBe(false);
    expect(verification.claim(undefined)).toBe(false);
  });

  it("经 AccountRequestRetry 对外：额外尝试数 1；401 仍不走 Start Plan 的凭据恢复", async () => {
    const { retry, request } = fixture();
    expect(retry.extraAttempts).toBe(0);
    expect(retry.claim(captchaRejected)).toBe(true);
    expect(retry.extraAttempts).toBe(1);
    expect(retry.takeReason()).toBe("captcha-retry");
    await retry.prepareRequest(request).refreshRuntimeHeadersBeforeAttempt!({
      attempt: 1,
      providerId: "account",
      modelId: "model",
    });
    expect(
      retry.claim(
        new APICallError({
          message: "Unauthorized",
          statusCode: 401,
          url: "https://model.test",
          requestBodyValues: {},
        }),
      ),
    ).toBe(false);
  });
});

describe("isRequestVerificationRejection", () => {
  it("只认 provider 业务码 3007", () => {
    expect(isRequestVerificationRejection(captchaRejected)).toBe(true);
    expect(
      isRequestVerificationRejection(
        new ProviderBusinessError({
          providerCode: 3007,
          providerId: "p",
          providerKind: "openai-compatible",
        }),
      ),
    ).toBe(true);
    expect(isRequestVerificationRejection(new Error("captcha verify failed"))).toBe(false);
    expect(isRequestVerificationRejection(undefined)).toBe(false);
  });
});

describe("createRequestVerificationEmptyStreamError", () => {
  const base = {
    providerId: "account:zai-start-plan",
    providerKind: "openai-compatible" as const,
  };

  it("openai-compatible 的 Start Plan 响应空流且请求带过验证码头 → 3007（HTTP 403 / responseStatus 200）", () => {
    const error = createRequestVerificationEmptyStreamError({
      ...base,
      accountMode: "start-plan",
      headers: { "X-ALIYUN-CAPTCHA-VERIFY-PARAM": " param-1 " },
    });
    expect(error).toBeInstanceOf(ProviderBusinessError);
    expect(error).toMatchObject({
      providerCode: "3007",
      providerId: "account:zai-start-plan",
      providerKind: "openai-compatible",
      providerMessage: "Captcha verification failed or the verify token was rejected.",
      responseStatus: 200,
      statusCode: 403,
    });
    expect(isRequestVerificationRejection(error)).toBe(true);
  });

  it("请求没带过验证码头、账号不是 Start Plan、或 provider 不是 openai-compatible 时不下结论", () => {
    expect(
      createRequestVerificationEmptyStreamError({
        ...base,
        accountMode: "start-plan",
        headers: { Authorization: "Bearer x" },
      }),
    ).toBeUndefined();
    expect(
      createRequestVerificationEmptyStreamError({
        ...base,
        accountMode: "start-plan",
        headers: { "x-aliyun-captcha-verify-param": "   " },
      }),
    ).toBeUndefined();
    expect(
      createRequestVerificationEmptyStreamError({ ...base, accountMode: "start-plan", headers: undefined }),
    ).toBeUndefined();
    expect(
      createRequestVerificationEmptyStreamError({
        ...base,
        accountMode: "individual-coding-plan",
        headers: { "x-aliyun-captcha-verify-param": "p" },
      }),
    ).toBeUndefined();
    expect(
      createRequestVerificationEmptyStreamError({
        ...base,
        providerKind: "anthropic",
        accountMode: "start-plan",
        headers: { "x-aliyun-captcha-verify-param": "p" },
      }),
    ).toBeUndefined();
  });
});
