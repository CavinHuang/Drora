// 还原自发行 bundle（官方 4.0.0）：Resources/glm/zcode.cjs（sha256 0de95ddd65d7712a3beeccc8ee6de53ea0ce96338eb427e52b2717ba2f3afe19）
// createModelRequestSecurityState @3929563、requiresClientRequestSigning @3929664、readHeader @3930030、
// 额外签名主机 @3930215、OfficialRequestSecurity @3930311；bootstrap 的进程级单例（createModelAdapter）@14594795。
// 开源树（a4b444514）同路径文件是「传输保护恒等、观测恒空」的端口桩，导出名沿用开源树（createModelRequestSecurityState）。
// 类名与函数名取原版名注解。分歧台账 92、specs/request-security-edition.md §8。
//
// Coding Plan 的模型请求带客户端签名；Start Plan／闲时／高速模式与第三方 baseURL 不签。签名观测按请求 id 暂存，
// runner 在请求结束时取走投递 telemetry。
import type { Logger, ModelRequestObservation } from "@drora/contracts";
import { resolveModelProviderFamilyIdByBaseURL, ZCODE_VERSION } from "@drora/shared";
import type { RegistryProviderConfig } from "@drora/provider";
import type {
  ModelRequestObservationSource,
  ModelRequestSecurityPort,
  ModelRequestSecurityState,
} from "../request-security.js";
import {
  ClientRequestSigningV4KeyCache,
  ClientRequestSigningV4Manager,
  type ClientSigningObserverEvent,
} from "./client-request-signing-v4.js";
import { readRequestObservationId, RequestObservationStore } from "./request-observation-store.js";

const ADDITIONAL_SIGNING_HOSTS = new Set(["api.chatglm.site", "zcode.chatglm.site"]);

export function createModelRequestSecurityState(): ModelRequestSecurityState {
  const keyCache = new ClientRequestSigningV4KeyCache();
  return {
    createExecution: ({ logger }: { logger?: Logger }) => new OfficialRequestSecurity(keyCache, logger),
  };
}

/** 哪些 provider 的模型请求要带客户端签名：Coding Plan 的两种凭据、官方根域与两个历史主机名；Start Plan／闲时／高速模式不签。 */
export function requiresClientRequestSigning(input: {
  access: RegistryProviderConfig["access"];
  baseURL: string;
}): boolean {
  const { access, baseURL } = input;
  if (
    access.type === "zhipu-account" &&
    (access.mode === "start-plan" || access.mode === "off-peak" || access.mode === "highspeed")
  ) {
    return false;
  }
  if (
    access.type === "zhipu-coding-plan-api-key" ||
    (access.type === "zhipu-account" &&
      (access.mode === "individual-coding-plan" || access.mode === "team-coding-plan")) ||
    resolveModelProviderFamilyIdByBaseURL(baseURL) !== null
  ) {
    return true;
  }
  try {
    return ADDITIONAL_SIGNING_HOSTS.has(new URL(baseURL).hostname.toLowerCase());
  } catch {
    return false;
  }
}

function readHeader(
  headers: Record<string, string> | undefined,
  name: string,
): string | undefined {
  if (!headers) return undefined;
  const lowered = name.toLowerCase();
  return Object.entries(headers).find(([key]) => key.toLowerCase() === lowered)?.[1]?.trim() || undefined;
}

export class OfficialRequestSecurity implements ModelRequestObservationSource, ModelRequestSecurityPort {
  private readonly logger: Logger | undefined;
  private readonly signingManager: ClientRequestSigningV4Manager;
  private readonly clientSigningObservations = new RequestObservationStore();
  private readonly accessModeUnsignedLoggedProviders = new Set<string>();

  constructor(keyCache: ClientRequestSigningV4KeyCache, logger?: Logger) {
    this.logger = logger;
    this.signingManager = new ClientRequestSigningV4Manager({
      keyCache,
      observer: (event) => this.observeClientSigning(event),
    });
  }

  take(requestId: string): ModelRequestObservation[] {
    return this.clientSigningObservations.take(requestId);
  }

  protectTransport({
    providerId,
    providerConfig,
    transport,
  }: Parameters<ModelRequestSecurityPort["protectTransport"]>[0]): typeof globalThis.fetch {
    return requiresClientRequestSigning(providerConfig)
      ? providerConfig.baseURL
        ? this.signingManager.createFetch(
            {
              apiKey: providerConfig.apiKey ?? "",
              baseURL: providerConfig.baseURL,
              clientVersion: readHeader(providerConfig.headers, "X-ZCode-App-Version") ?? ZCODE_VERSION,
              providerId,
            },
            transport,
          )
        : transport
      : resolveModelProviderFamilyIdByBaseURL(providerConfig.baseURL) !== null
        ? this.createAccessModeUnsignedFetch(providerId, transport)
        : transport;
  }

  private observeClientSigning(event: ClientSigningObserverEvent): void {
    if (event.requestId) this.clientSigningObservations.record(event.requestId, event.observation);
    const { kind, ...detail } = event.observation;
    const context = {
      ...detail,
      event: `model.client_signing.${kind}`,
      providerId: event.providerId,
      requestId: event.requestId,
      sessionId: event.sessionId,
    };
    switch (kind) {
      case "signed_sent":
        this.logger?.debug("Client request signing applied", context);
        return;
      case "unsigned_sent":
        this.logger?.info("Client request sent without signature", context);
        return;
      case "handshake_failed":
        this.logger?.warn("Client signing handshake failed", context);
        return;
      case "verify_rejected":
        this.logger?.warn("Client signing rejected by gateway", context);
        return;
      case "bypass_entered":
        this.logger?.warn("Client signing entered BYPASS for current signer generation", context);
        return;
      case "request_failed_closed":
        this.logger?.warn("Client signing failed closed", context);
    }
  }

  /** 访问模式不签（Start Plan／闲时／高速）：请求原样发出，只记观测；每个 provider 打一条日志。 */
  private createAccessModeUnsignedFetch(providerId: string, transport: typeof globalThis.fetch): typeof globalThis.fetch {
    return (input, init) => {
      const requestId = readRequestObservationId(input, init);
      const observation: ModelRequestObservation = { kind: "unsigned_sent", reason: "access_mode" };
      if (requestId) this.clientSigningObservations.record(requestId, observation);
      if (!this.accessModeUnsignedLoggedProviders.has(providerId)) {
        this.accessModeUnsignedLoggedProviders.add(providerId);
        this.logger?.info("Client request signing skipped by provider access mode", {
          event: "model.client_signing.unsigned_sent",
          providerId,
          reason: "access_mode",
          requestId,
        });
      }
      return transport(input, init);
    };
  }
}
