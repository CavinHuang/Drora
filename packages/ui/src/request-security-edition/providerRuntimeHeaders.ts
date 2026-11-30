// 还原自发行 bundle（官方 4.0.0）：app.asar!/out/renderer/assets/styles-D2WmIVpU.js
// （sha256 409394dc0d291b4a48c8db8761ed96ab744e733c17a56eb6373fa5e968cddf81）字符偏移 2810900–2813245
// （运行时请求头的应答、按请求合并、取消）。renderer 产物不保留函数名，本文件的函数名与局部名是还原时自拟；
// 日志字符串、应答形态、合并键与分支逐项对原版。开源树同目录只有端口桩。分歧台账 88、specs/request-security-edition.md §3。
import type {
  DroraAgentProviderRuntimeHeadersRequest,
  ICodingPlanSubscriptionService,
  IDroraSessionService,
  IProviderSettingsService,
} from "@drora/services";
import type {
  DroraProviderRuntimeHeadersCancelled,
  DroraProviderRuntimeHeadersRequestParams,
} from "@drora/shared";
import { logger } from "@/logger.js";
import {
  isStartPlanZhipuAccount,
  resolveProviderRuntimeHeaders,
  type ProviderAccountAccess,
} from "./aliyunCaptchaVerification.js";
import { classifyCaptchaError, raceAbort } from "./diagnostics.js";

interface ProviderRuntimeHeadersRequestInput {
  request: DroraAgentProviderRuntimeHeadersRequest;
  droraSessionService: Pick<IDroraSessionService, "respondProviderRuntimeHeaders">;
  codingPlanSubscriptionService: Pick<
    ICodingPlanSubscriptionService,
    "getRequestVerificationConfig"
  >;
  providerSettingsService: Pick<IProviderSettingsService, "getView">;
  signal: AbortSignal;
}

interface InflightRequest {
  promise: Promise<void>;
  controller: AbortController;
}

const inflightRequests = new Map<string, InflightRequest>();

function requestKey(
  request: Pick<DroraProviderRuntimeHeadersRequestParams, "workspace" | "sessionId" | "requestId">,
): string {
  return [
    request.workspace.workspaceIdentity?.trim() || request.workspace.workspacePath,
    request.sessionId,
    request.requestId,
  ].join("::");
}

async function readProviderAccountAccess(input: {
  providerId: string;
  providerSettingsService: Pick<IProviderSettingsService, "getView">;
}): Promise<{ access: ProviderAccountAccess | null | undefined } | undefined> {
  const effectiveConfig = (await input.providerSettingsService.getView()).providers.find(
    (provider) => provider.providerId === input.providerId,
  )?.effectiveConfig;
  return effectiveConfig ? { access: effectiveConfig.access } : undefined;
}

async function respondProviderRuntimeHeadersRequest(
  input: ProviderRuntimeHeadersRequestInput,
): Promise<void> {
  logger.lifecycle.info("[captcha-diagnostics]", {
    event: "request.received",
    requestId: input.request.requestId,
    providerId: input.request.providerId,
    source: input.request.reason,
  });
  let errorKind: string | undefined;
  let errorMessage: string | undefined;
  let headers: Record<string, string> | undefined;
  try {
    const providerConfig = input.request.accountAccess
      ? { access: input.request.accountAccess }
      : await raceAbort(
          readProviderAccountAccess({
            providerId: input.request.providerId,
            providerSettingsService: input.providerSettingsService,
          }),
          input.signal,
        );
    input.signal.throwIfAborted();
    if (isStartPlanZhipuAccount(providerConfig)) {
      headers = (
        await resolveProviderRuntimeHeaders({
          requestId: input.request.requestId,
          requestVerificationConfig: input.request.requestVerificationConfig,
          providerId: input.request.providerId,
          providerConfig,
          codingPlanSubscriptionService: input.codingPlanSubscriptionService,
          source: input.request.reason === "captcha-retry" ? "captcha_retry" : "send_preflight",
          signal: input.signal,
        })
      )?.headers;
    }
  } catch (error) {
    if (input.signal.aborted) {
      logger.lifecycle.info("[captcha-diagnostics]", {
        event: "request.cancelled",
        requestId: input.request.requestId,
      });
      return;
    }
    errorKind = classifyCaptchaError(error);
    errorMessage = error instanceof Error ? error.message : String(error);
    logger.warn("[captcha] provider runtime headers refresh failed", {
      providerId: input.request.providerId,
      requestId: input.request.requestId,
      error: errorMessage,
    });
  }
  if (input.signal.aborted) return;
  logger.lifecycle.info("[captcha-diagnostics]", {
    event: "request.respond",
    requestId: input.request.requestId,
    headersApplied: !!headers,
    errorKind,
  });
  await input.droraSessionService.respondProviderRuntimeHeaders({
    workspacePath: input.request.workspace.workspacePath,
    workspaceIdentity: input.request.workspace.workspaceIdentity,
    sessionId: input.request.sessionId,
    requestId: input.request.requestId,
    response: headers
      ? { headersApplied: true, runtimeProviderHeaders: headers }
      : {
          headersApplied: false,
          ...(errorMessage ? { errorMessage } : {}),
        },
  });
}

/** 同一 (workspace, session, request) 的重复投递合并到同一次应答。 */
export async function handleProviderRuntimeHeadersRequest(
  input: Omit<ProviderRuntimeHeadersRequestInput, "signal">,
): Promise<void> {
  const key = requestKey(input.request);
  const inflight = inflightRequests.get(key);
  if (inflight) {
    logger.info("[captcha] provider runtime headers request coalesced", {
      providerId: input.request.providerId,
      requestId: input.request.requestId,
      sessionId: input.request.sessionId,
    });
    try {
      await inflight.promise;
    } catch (error) {
      logger.warn("[captcha] provider runtime headers coalesced response failed", {
        error: error instanceof Error ? error.message : String(error),
        providerId: input.request.providerId,
        requestId: input.request.requestId,
        sessionId: input.request.sessionId,
      });
    }
    return;
  }
  const controller = new AbortController();
  const promise = respondProviderRuntimeHeadersRequest({
    ...input,
    signal: controller.signal,
  }).finally(() => {
    inflightRequests.delete(key);
  });
  inflightRequests.set(key, { promise, controller });
  try {
    await promise;
  } catch (error) {
    logger.warn("[captcha] provider runtime headers response failed", {
      error: error instanceof Error ? error.message : String(error),
      providerId: input.request.providerId,
      requestId: input.request.requestId,
      sessionId: input.request.sessionId,
    });
  }
}

export function cancelProviderRuntimeHeadersRequest(
  cancelled: DroraProviderRuntimeHeadersCancelled,
): void {
  const inflight = inflightRequests.get(requestKey(cancelled));
  if (!inflight || inflight.controller.signal.aborted) return;
  logger.info("[captcha] provider runtime headers cancelled", {
    requestId: cancelled.requestId,
    sessionId: cancelled.sessionId,
  });
  inflight.controller.abort(new DOMException("Captcha request cancelled", "AbortError"));
}
