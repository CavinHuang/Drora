// 还原自发行 bundle（官方 4.0.0）：app.asar!/out/renderer/assets/styles-D2WmIVpU.js
// （sha256 409394dc0d291b4a48c8db8761ed96ab744e733c17a56eb6373fa5e968cddf81）字符偏移 2799924–2810900
// （验证码头、ARMS 上报、provider 解析、配置缓存、验证队列、参数采集、运行时请求头解析）与 2798620–2799000
// 的 Start Plan 账号判定。renderer 产物不保留函数名，本文件的函数名与局部名是还原时自拟；常量、阈值、
// 日志字符串、事件字段与分支逐项对原版。开源树同目录只有端口桩。分歧台账 88、specs/request-security-edition.md §3、§4。
import type { ICodingPlanSubscriptionService } from "@drora/services";
import {
  decodeCustomModelValue,
  isLocalePreference,
  type DroraConfigOption,
  type IPlatformService,
  type RequestVerificationConfig,
} from "@drora/shared";
import { parseCustomProviderIdFromSupplierKey } from "@/lib/modelConfigSync.js";
import { logger } from "@/logger.js";
import { prewarmController, verify, type AliyunCaptchaSdkConfig } from "./aliyunCaptchaSdk.js";
import { raceAbort } from "./diagnostics.js";

const CAPTCHA_VERIFY_PARAM_HEADER = "X-Aliyun-Captcha-Verify-Param";
const CAPTCHA_VERIFY_REGION_HEADER = "X-Aliyun-Captcha-Verify-Region";
/** ARMS 自定义事件名与分组。 */
const VERIFICATION_EVENT_NAME = "aliyun_captcha_verification";
const VERIFICATION_EVENT_GROUP = "captcha";
/** 一次采集（含交互滑块）的总上限。 */
const VERIFY_TIMEOUT_MS = 120_000;
/** 配置读取结果的缓存期。 */
const CONFIG_CACHE_MS = 60_000;
const LOCALE_PREFERENCE_KEY = "drora-locale-preference";
const VERIFICATION_FAILED_MESSAGE = "Captcha verification failed. Please try again.";
const DEFAULT_SOURCE = "send_preflight";

function buildClaimHeaders(input: {
  providerId: string;
  captchaVerifyParam: string;
  captchaRegion?: string;
}): Record<string, string> {
  const region = input.captchaRegion?.trim();
  return {
    [CAPTCHA_VERIFY_PARAM_HEADER]: input.captchaVerifyParam,
    ...(region ? { [CAPTCHA_VERIFY_REGION_HEADER]: region } : {}),
  };
}

let reporter: IPlatformService | null = null;

/** Root 在挂载时注入宿主上报器，卸载时置空。 */
export function setRequestSecurityReporter(platform: IPlatformService | null): void {
  reporter = platform;
}

function buildVerificationEvent(input: { result: string; source?: string; providerId?: string }) {
  const tracelessPassed = input.result === "traceless_passed";
  const captchaDisplayed =
    input.result === "interactive_displayed" || input.result === "interactive_passed";
  return {
    name: VERIFICATION_EVENT_NAME,
    group: VERIFICATION_EVENT_GROUP,
    value: 1,
    properties: {
      result: input.result,
      source: input.source,
      provider_id: input.providerId,
      traceless_passed: tracelessPassed,
      captcha_displayed: captchaDisplayed,
      traceless_passed_count: Number(!!tracelessPassed),
      captcha_displayed_count: Number(!!captchaDisplayed),
    },
  };
}

function reportVerificationResult(input: {
  result: string;
  source?: string;
  providerId?: string;
}): void {
  if (!reporter) return;
  reporter.reportArmsCustomEvent(buildVerificationEvent(input)).catch((error) => {
    logger.warn("[captcha] ARMS 自定义事件上报失败", {
      result: input.result,
      source: input.source,
      error: error instanceof Error ? error.message : String(error),
    });
  });
}

function readConfigOption(options: DroraConfigOption[], category: string): string | null {
  const option = options.find(
    (candidate) => candidate.category === category && candidate.type === "select",
  );
  return (typeof option?.currentValue === "string" ? option.currentValue.trim() : "") || null;
}

function readModelConfigOption(options: DroraConfigOption[]): string | null {
  return readConfigOption(options, "model");
}

function providerIdBeforeSlash(value: string): string | null {
  const trimmed = value.trim();
  const separator = trimmed.indexOf("/");
  return separator <= 0 ? null : trimmed.slice(0, separator).trim() || null;
}

function resolveProviderIdFromModelValue(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return null;
  const custom = decodeCustomModelValue(trimmed);
  return custom?.providerId ? custom.providerId : providerIdBeforeSlash(trimmed);
}

/** 对账用：从任务快照里解析这次验证归属的 provider。 */
export function resolveRequestVerificationProviderId(input: {
  configOptions?: DroraConfigOption[] | null;
  selectedSupplierKey?: string | null;
  taskMeta?: { model?: string };
}): string | null {
  return (
    resolveProviderIdFromModelValue(
      input.configOptions ? readModelConfigOption(input.configOptions) : null,
    ) ||
    (input.selectedSupplierKey
      ? parseCustomProviderIdFromSupplierKey(input.selectedSupplierKey)
      : null) ||
    resolveProviderIdFromModelValue(input.taskMeta?.model)
  );
}

/** providerSettings 视图里 access 的最小形态；只看 type 与 mode。 */
export interface ProviderAccountAccess {
  type: string;
  mode?: string | null;
}

export function isStartPlanZhipuAccount(
  config: { access?: ProviderAccountAccess | null } | null | undefined,
): boolean {
  return config?.access?.type === "zhipu-account" && config.access.mode === "start-plan";
}

const lastVerifyParams = new Map<string, { param: string; obtainedAt: number }>();
const lastCertifyIds = new Map<string, string>();
let verificationQueueTail: Promise<void> = Promise.resolve();

/** 记住最近一次参数；配置关闭或跳过时清掉，避免旧参数被误用。 */
function rememberVerifyParam(providerId: string, param: string): void {
  const key = providerId.trim();
  if (param.trim()) lastVerifyParams.set(key, { param: param.trim(), obtainedAt: Date.now() });
}

function forgetVerifyParam(providerId: string): void {
  lastVerifyParams.delete(providerId.trim());
}

let verificationConfigCache: { value: RequestVerificationConfig | null; expiresAt: number } | null =
  null;
let verificationConfigPromise: Promise<RequestVerificationConfig | null> | null = null;

/** 60 秒缓存；读取失败按 null，不抛。 */
async function getVerificationConfig(
  service: Pick<ICodingPlanSubscriptionService, "getRequestVerificationConfig"> | undefined,
): Promise<RequestVerificationConfig | null> {
  const now = Date.now();
  if (verificationConfigCache && verificationConfigCache.expiresAt > now) {
    return verificationConfigCache.value;
  }
  return (
    verificationConfigPromise ||
    (verificationConfigPromise = (async () => {
      try {
        const config = await service?.getRequestVerificationConfig();
        verificationConfigCache = { value: config ?? null, expiresAt: now + CONFIG_CACHE_MS };
        return config ?? null;
      } catch {
        return null;
      }
    })().finally(() => {
      verificationConfigPromise = null;
    }))
  );
}

/** 配置缺失、被关闭或 region/prefix/sceneId 不全时不能发起验证。 */
function isVerificationConfigUnusable(config: RequestVerificationConfig | null): boolean {
  return !config || config.enabled === false
    ? true
    : !config.region || !config.prefix || !config.sceneId;
}

function readLocalePreference(): string | null {
  if (typeof localStorage > "u" || typeof localStorage.getItem !== "function") return null;
  const value = localStorage.getItem(LOCALE_PREFERENCE_KEY);
  return isLocalePreference(value) ? value : null;
}

/** 阿里云 SDK 的语言参数只有 cn／en。 */
function resolveCaptchaLanguage(): string {
  const preference = readLocalePreference();
  return preference === "zh-CN"
    ? "cn"
    : preference && preference !== "system"
      ? "en"
      : (typeof navigator > "u" ? "" : navigator.language.toLowerCase()).startsWith("zh")
        ? "cn"
        : "en";
}

function toSdkConfig(config: RequestVerificationConfig): AliyunCaptchaSdkConfig {
  return {
    region: config.region,
    prefix: config.prefix,
    sceneId: config.sceneId,
    language: resolveCaptchaLanguage(),
  };
}

/** 全局只跑一个验证：排在队尾，轮到自己时才执行。 */
async function runInVerificationQueue<T>(
  providerId: string | undefined,
  task: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const previous = verificationQueueTail;
  let release!: () => void;
  const turn = new Promise<void>((resolve) => {
    release = resolve;
  });
  verificationQueueTail = previous.then(() => turn);
  try {
    await raceAbort(previous, signal);
    signal?.throwIfAborted();
    logger.debug("[captcha] zcode-plan verification queue slot acquired", {
      providerId: providerId ?? null,
    });
    return await task();
  } finally {
    release();
  }
}

async function runVerification(
  config: RequestVerificationConfig,
  options: {
    providerId?: string;
    requestId?: string;
    source?: string;
    signal?: AbortSignal;
  },
): Promise<string> {
  const providerId = options.providerId?.trim();
  const sdkConfig = toSdkConfig(config);
  return await runInVerificationQueue(
    providerId,
    async () => {
      let interactiveDisplayed = false;
      const param = await verify(sdkConfig, {
        diagnosticContext: {
          requestId: options.requestId,
          providerId,
          source: options.source ?? DEFAULT_SOURCE,
        },
        signal: options.signal,
        allowInteractive: true,
        timeoutMs: VERIFY_TIMEOUT_MS,
        onInteractiveChallenge: () => {
          interactiveDisplayed = true;
        },
      });
      options.signal?.throwIfAborted();
      if (providerId) rememberVerifyParam(providerId, param);
      reportVerificationResult({
        result: interactiveDisplayed ? "interactive_displayed" : "traceless_passed",
        source: options.source ?? DEFAULT_SOURCE,
        providerId,
      });
      return param;
    },
    options.signal,
  );
}

/** 预热只建实例；任何失败都吞掉，点击时再重试。 */
export async function prewarmVerification(
  service: Pick<ICodingPlanSubscriptionService, "getRequestVerificationConfig">,
): Promise<void> {
  const config = await getVerificationConfig(service);
  if (!config || isVerificationConfigUnusable(config)) return;
  try {
    await prewarmController(toSdkConfig(config));
  } catch {
    /* 预热失败不影响后续正常采集 */
  }
}

/** 配置可用时采集一次参数；配置缺失或不可用返回 undefined。 */
export async function acquireVerificationParam(
  service: Pick<ICodingPlanSubscriptionService, "getRequestVerificationConfig">,
  options: { signal?: AbortSignal; source?: string } = {},
): Promise<string | undefined> {
  options.signal?.throwIfAborted();
  const config = await raceAbort(getVerificationConfig(service), options.signal);
  options.signal?.throwIfAborted();
  if (!config || isVerificationConfigUnusable(config)) return undefined;
  return await runVerification(config, options);
}

function noteCertifyId(providerId: string, param: string): void {
  const certifyId = readCertifyId(param);
  if (!certifyId) return;
  const previous = lastCertifyIds.get(providerId);
  if (previous && previous === certifyId) {
    logger.warn("[captcha] certifyId 与上一轮相同，请求可能触发 F008 重复提交", {
      providerId,
      certifyId,
    });
  }
  lastCertifyIds.set(providerId, certifyId);
  logger.debug("[captcha] prepared certifyId for send", {
    providerId,
    certifyId,
    reusedFromPrevious: previous === certifyId,
  });
}

function readCertifyId(param: string): string | undefined {
  const trimmed = param.trim();
  if (!trimmed.startsWith("{")) return undefined;
  try {
    const parsed = JSON.parse(trimmed) as { certifyId?: unknown };
    return typeof parsed.certifyId === "string" ? parsed.certifyId : undefined;
  } catch {
    return undefined;
  }
}

export interface ProviderRuntimeHeadersInput {
  requestId: string;
  requestVerificationConfig?: RequestVerificationConfig | null;
  providerId: string;
  providerConfig: { access?: ProviderAccountAccess | null } | undefined;
  codingPlanSubscriptionService: Pick<
    ICodingPlanSubscriptionService,
    "getRequestVerificationConfig"
  >;
  source?: string;
  signal?: AbortSignal;
}

/**
 * 只对 zhipu-account 的 Start Plan 采集；配置关闭或跳过时回空头，配置不可用时抛错，
 * 采集到参数后回两个验证码头。
 */
export async function resolveProviderRuntimeHeaders(
  input: ProviderRuntimeHeadersInput,
): Promise<{ captchaVerifyParam?: string; headers: Record<string, string> } | undefined> {
  if (!isStartPlanZhipuAccount(input.providerConfig)) return undefined;
  const config =
    input.requestVerificationConfig ??
    (await raceAbort(getVerificationConfig(input.codingPlanSubscriptionService), input.signal));
  input.signal?.throwIfAborted();
  if (config?.enabled === false || config?.skipModelRequest === true) {
    forgetVerifyParam(input.providerId);
    return { headers: {} };
  }
  if (!config || isVerificationConfigUnusable(config)) {
    throw new Error(VERIFICATION_FAILED_MESSAGE);
  }
  const param = await runVerification(config, {
    providerId: input.providerId,
    requestId: input.requestId,
    source: input.source,
    signal: input.signal,
  });
  if (!param?.trim()) throw new Error(VERIFICATION_FAILED_MESSAGE);
  noteCertifyId(input.providerId, param);
  const headers = buildClaimHeaders({
    providerId: input.providerId,
    captchaVerifyParam: param,
    captchaRegion: config.region,
  });
  forgetVerifyParam(input.providerId);
  return { captchaVerifyParam: param, headers };
}
