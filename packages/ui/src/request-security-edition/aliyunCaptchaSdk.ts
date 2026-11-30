// 还原自发行 bundle（官方 4.0.0）：app.asar!/out/renderer/assets/styles-D2WmIVpU.js
// （sha256 409394dc0d291b4a48c8db8761ed96ab744e733c17a56eb6373fa5e968cddf81）字符偏移 2788625–2799924
// （常量、SDK 载荷读取、脚本装载、控制器生命周期、单次验证 verify）。renderer 产物不保留函数名，本文件的函数名与
// 局部名是还原时自拟；阈值、文案、日志标签、SDK 选项与回调分支逐项对原版。开源树同目录只有端口桩。
// 分歧台账 88、specs/request-security-edition.md §3、§4。
//
// 唯一一处与原版字节不同的内容：官方的默认验证码角标是 Drora 的 64×64 品牌位图，这里换成 Drora 品牌图
// （packages/ui/src/assets/drora-mark.svg 以 rsvg-convert 渲染成同尺寸 PNG），依据 specs/drora-rename.md 规则 4。
import { logger } from "@/logger.js";
import {
  createAttemptDiagnostics,
  raceAbort,
  type CaptchaAttemptDiagnostics,
  type CaptchaAttemptDiagnosticsContext,
} from "./diagnostics.js";

const ALIYUN_CAPTCHA_SCRIPT_URL =
  "https://o.alicdn.com/captcha-frontend/aliyunCaptcha/AliyunCaptcha.js";
/** 等 SDK 实例就绪的上限。 */
const INSTANCE_WAIT_TIMEOUT_MS = 10_000;
/** SDK 脚本装载完成后到首次触发之间至少留出的间隔。 */
const TRIGGER_DELAY_MS = 2_000;
/** 同一配置键下控制器可直接复用的期限。 */
const CONTROLLER_FRESH_MS = 1_200_000;
const CAPTCHA_MOUNT_ELEMENT_ID = "drora-aliyun-captcha-element";
const DEFAULT_CAPTCHA_LOGO =
  "data:image/png;base64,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";

/** 无感验证走不通、又不允许弹交互时的拒绝信号；调用方据此决定是否降级。 */
export class CaptchaInteractiveRequiredError extends Error {
  code = "CAPTCHA_INTERACTIVE_REQUIRED";

  constructor(message = "Captcha requires interactive verification.") {
    super(message);
    this.name = "CaptchaInteractiveRequiredError";
  }
}

export interface AliyunCaptchaInstance {
  show?: () => void;
  startTracelessVerification?: () => void;
}

export interface AliyunCaptchaSdkConfig {
  region?: string;
  prefix?: string;
  sceneId?: string;
  mode?: string;
  language?: string;
  captchaLogoImg?: string;
}

interface CaptchaController {
  diagnostics: CaptchaAttemptDiagnostics;
  configKey: string;
  buttonElement: HTMLButtonElement;
  buttonSelector: string;
  instancePromise: Promise<AliyunCaptchaInstance>;
  initStartedAt: number;
}

interface InitializingEntry {
  completion: Promise<void>;
  drain?: Promise<void>;
}

interface PendingAttempt {
  resolve(captchaVerifyParam: string): void;
  reject(error: unknown): void;
  allowInteractive: boolean;
  awaitingDeferredSdkSuccess?: boolean;
  handleDeferredFail?(error: unknown): void;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && !!value;
}

function readSdkFailPayload(value: unknown): {
  success?: boolean;
  verifyResult?: boolean;
  verifyCode?: string;
  certifyId?: string;
} | null {
  if (!isObject(value)) return null;
  const verifyCode =
    typeof value.verifyCode === "string"
      ? value.verifyCode
      : typeof value.VerifyCode === "string"
        ? value.VerifyCode
        : undefined;
  return {
    success: typeof value.success === "boolean" ? value.success : undefined,
    verifyResult: typeof value.verifyResult === "boolean" ? value.verifyResult : undefined,
    verifyCode,
    certifyId: typeof value.certifyId === "string" ? value.certifyId : undefined,
  };
}

/** SDK 的重复提交码。 */
function isDuplicateSubmission(value: unknown): boolean {
  return readSdkFailPayload(value)?.verifyCode === "F008";
}

function readFailParam(value: unknown): string | undefined {
  if (!isObject(value)) return undefined;
  return (
    (typeof value.captchaVerifyParam === "string"
      ? value.captchaVerifyParam
      : typeof value.CaptchaVerifyParam === "string"
        ? value.CaptchaVerifyParam
        : undefined
    )?.trim() || undefined
  );
}

/** fail 回调里也能出现终态通过。 */
function isTerminalPass(value: unknown): boolean {
  const payload = readSdkFailPayload(value);
  return payload
    ? (payload.success === true && payload.verifyResult === true) || payload.verifyCode === "T006"
    : false;
}

/** SDK 还在升级、稍后会补发 success 的中间态。 */
function isAwaitingUpgrade(value: unknown): boolean {
  const payload = readSdkFailPayload(value);
  return payload
    ? payload.success === true &&
        payload.verifyResult === false &&
        (!payload.verifyCode || payload.verifyCode === "F015")
    : false;
}

function isDeferredSuccess(value: unknown): boolean {
  return isAwaitingUpgrade(value)
    ? true
    : isTerminalPass(value) && readFailParam(value) === undefined;
}

function describeSdkFail(value: unknown) {
  const payload = readSdkFailPayload(value);
  return {
    verifyCode: payload?.verifyCode ?? null,
    success: payload?.success ?? null,
    verifyResult: payload?.verifyResult ?? null,
    certifyId: payload?.certifyId ?? null,
    awaitingUpgrade: isAwaitingUpgrade(value),
    terminalPass: isTerminalPass(value),
    hasParamInFail: !!readFailParam(value),
    duplicateSubmission: isDuplicateSubmission(value),
  };
}

function firstString(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
  }
  return null;
}

function firstFiniteNumber(record: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return null;
}

function describeSdkError(error: unknown) {
  const fail = describeSdkFail(error);
  return isObject(error)
    ? {
        ...fail,
        aliyunErrorCode: firstString(error, ["Code", "code", "errorCode", "ErrorCode"]),
        aliyunErrorMessage: firstString(error, [
          "Message",
          "message",
          "errorMessage",
          "ErrorMessage",
          "msg",
        ]),
        requestId: firstString(error, ["RequestId", "requestId", "requestID"]),
        hostId: firstString(error, ["HostId", "hostId"]),
        statusCode: firstFiniteNumber(error, ["StatusCode", "statusCode", "status"]),
        errorName: error instanceof Error ? error.name : null,
      }
    : {
        ...fail,
        aliyunErrorCode: null,
        aliyunErrorMessage: error instanceof Error ? error.message : String(error),
        requestId: null,
        hostId: null,
        statusCode: null,
        errorName: error instanceof Error ? error.name : null,
      };
}

let scriptLoadPromise: Promise<void> | null = null;
let activeController: CaptchaController | null = null;
let initializing: InitializingEntry | null = null;
let pendingAttempt: PendingAttempt | null = null;
let attemptInProgress = false;
let scriptLoadedAt = 0;

function debugCaptcha(event: string, fields: Record<string, unknown>): void {
  logger.debug("[captcha]", event, fields);
}

function resetController(): void {
  activeController?.diagnostics.event("controller.reset", {
    controllerId: activeController.diagnostics.id,
  });
  pendingAttempt = null;
  activeController = null;
  if (typeof document < "u") document.getElementById(CAPTCHA_MOUNT_ELEMENT_ID)?.replaceChildren();
}

function computeConfigKey(config: AliyunCaptchaSdkConfig): string {
  return [
    config.region,
    config.prefix,
    config.sceneId,
    config.mode ?? "popup",
    config.language ?? "",
    config.captchaLogoImg ?? DEFAULT_CAPTCHA_LOGO,
  ].join("::");
}

function readHostElements(): void {
  const container = document.getElementById("drora-aliyun-captcha-container");
  const mount = document.getElementById(CAPTCHA_MOUNT_ELEMENT_ID);
  const button = document.getElementById("drora-aliyun-captcha-button");
  if (!(container instanceof HTMLElement))
    throw new Error("Captcha host container is not mounted.");
  if (!(mount instanceof HTMLElement)) throw new Error("Captcha host element is not mounted.");
  if (!(button instanceof HTMLButtonElement))
    throw new Error("Captcha host button is not mounted.");
}

function readFallbackButton(): { buttonElement: HTMLButtonElement; buttonSelector: string } {
  const button = document.getElementById("drora-aliyun-captcha-button");
  if (!(button instanceof HTMLButtonElement))
    throw new Error("Captcha fallback button is not mounted.");
  return { buttonElement: button, buttonSelector: "#drora-aliyun-captcha-button" };
}

function loadCaptchaScript(): Promise<void> {
  return (
    scriptLoadPromise ||
      (scriptLoadPromise = new Promise<void>((resolve, reject) => {
        if (typeof window > "u" || typeof document > "u") {
          reject(new Error("Captcha requires browser environment."));
          return;
        }
        if (typeof window.initAliyunCaptcha === "function") {
          resolve();
          return;
        }
        const failLoad = (element: HTMLScriptElement) => {
          element.remove();
          reject(new Error("Failed to load captcha script."));
        };
        const existing = document.querySelector<HTMLScriptElement>(
          `script[src="${ALIYUN_CAPTCHA_SCRIPT_URL}"]`,
        );
        if (existing) {
          existing.addEventListener("load", () => resolve(), { once: true });
          existing.addEventListener("error", () => failLoad(existing), { once: true });
          return;
        }
        const element = document.createElement("script");
        element.src = ALIYUN_CAPTCHA_SCRIPT_URL;
        element.async = true;
        element.onload = () => {
          scriptLoadedAt = Date.now();
          resolve();
        };
        element.onerror = () => failLoad(element);
        document.head.appendChild(element);
      }).catch((error) => {
        scriptLoadPromise = null;
        throw error;
      })),
    scriptLoadPromise
  );
}

function rejectPendingAttempt(error: unknown): void {
  const pending = pendingAttempt;
  pendingAttempt = null;
  pending?.reject(error);
}

/** SDK fail 回调的分流：终态通过／待升级／重复提交／真失败。 */
function handleSdkFail(error: unknown, rejectInstance: (error: unknown) => void): void {
  const details = describeSdkFail(error);
  const pending = pendingAttempt;
  if (!pending && isDeferredSuccess(error)) {
    debugCaptcha("sdk.fail.stale_after_success", details);
    return;
  }
  debugCaptcha("sdk.fail", details);
  logger.info("[captcha] aliyun sdk fail", details);
  if (isTerminalPass(error)) {
    const param = readFailParam(error);
    if (param) {
      debugCaptcha("sdk.fail.terminal_pass", details);
      logger.info("[captcha] aliyun sdk terminal pass from fail", details);
      const current = pendingAttempt;
      pendingAttempt = null;
      current?.resolve(param);
      return;
    }
    if (pending) pending.awaitingDeferredSdkSuccess = true;
    return;
  }
  if (isDeferredSuccess(error)) {
    const current = pendingAttempt;
    if (!current) {
      rejectInstance(new CaptchaInteractiveRequiredError());
      return;
    }
    if (current && !current.allowInteractive) {
      rejectPendingAttempt(new CaptchaInteractiveRequiredError());
      return;
    }
    current.awaitingDeferredSdkSuccess = true;
    current.handleDeferredFail?.(error);
    return;
  }
  if (isDuplicateSubmission(error)) {
    debugCaptcha("sdk.fail.duplicate", details);
    logger.warn("[captcha] aliyun sdk duplicate submission", details);
    const current = pendingAttempt;
    resetController();
    if (current && !current.allowInteractive) {
      current.reject(new CaptchaInteractiveRequiredError());
      return;
    }
    current?.reject(error ?? new Error("Captcha verification data was already submitted."));
    return;
  }
  if (pendingAttempt && !pendingAttempt.allowInteractive) {
    rejectPendingAttempt(new CaptchaInteractiveRequiredError());
    return;
  }
  rejectInstance(error ?? new Error("Captcha failed before instance ready."));
  rejectPendingAttempt(error ?? new Error("Captcha failed."));
}

async function drainInitializing(signal?: AbortSignal): Promise<void> {
  while (initializing) {
    const entry = initializing;
    entry.drain ??= new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        reject(
          new Error(
            "Captcha initialization timed out. Please restart the app or reload the page and try again.",
          ),
        );
      }, INSTANCE_WAIT_TIMEOUT_MS);
      entry.completion.then(() => {
        window.clearTimeout(timeout);
        resolve();
      });
    });
    await raceAbort(entry.drain, signal);
  }
}

/** 取得（必要时新建）当前配置的 SDK 控制器；prewarmOnly 时遇到进行中的验证直接放弃。 */
async function ensureController(
  config: AliyunCaptchaSdkConfig,
  diagnostics: CaptchaAttemptDiagnostics,
  signal?: AbortSignal,
  prewarmOnly = false,
): Promise<CaptchaController | undefined> {
  signal?.throwIfAborted();
  if (prewarmOnly && attemptInProgress) return undefined;
  const missingKeys = (["region", "prefix", "sceneId"] as const).filter(
    (key) => typeof config[key] !== "string" || !config[key].trim(),
  );
  if (missingKeys.length > 0) {
    diagnostics.event("config.invalid", { missingKeys });
    logger.warn("[captcha] aliyun sdk config incomplete", {
      missingKeys,
      prewarmOnly,
    });
    if (prewarmOnly) return undefined;
    throw new Error("Request verification configuration is invalid");
  }
  const configKey = computeConfigKey(config);
  const freshController = (): CaptchaController | undefined => {
    const current = activeController;
    return current?.configKey === configKey &&
      Date.now() - current.initStartedAt < CONTROLLER_FRESH_MS
      ? current
      : undefined;
  };
  const fresh = freshController();
  if (fresh) return fresh;
  if (activeController) resetController();
  if (initializing) {
    diagnostics.stage("initialization_drain");
    await drainInitializing(signal);
  }
  if (prewarmOnly && attemptInProgress) return undefined;
  const freshAfterDrain = freshController();
  if (freshAfterDrain) return freshAfterDrain;
  window.AliyunCaptchaConfig = { region: config.region, prefix: config.prefix };
  diagnostics.stage("script_load");
  await raceAbort(loadCaptchaScript(), signal);
  diagnostics.event("script.ready");
  signal?.throwIfAborted();
  if (initializing) {
    diagnostics.stage("initialization_drain");
    await drainInitializing(signal);
  }
  if (prewarmOnly && attemptInProgress) return undefined;
  const freshAfterLoad = freshController();
  if (freshAfterLoad) return freshAfterLoad;
  const initAliyunCaptcha = window.initAliyunCaptcha;
  if (typeof initAliyunCaptcha !== "function") throw new Error("Captcha SDK is unavailable.");
  readHostElements();
  const { buttonElement, buttonSelector } = readFallbackButton();
  window.AliyunCaptchaConfig = { region: config.region, prefix: config.prefix };
  let resolveInstance!: (instance: AliyunCaptchaInstance) => void;
  let rejectInstance!: (error: unknown) => void;
  const controller: CaptchaController = {
    diagnostics,
    configKey,
    buttonElement,
    buttonSelector,
    instancePromise: new Promise<AliyunCaptchaInstance>((resolve, reject) => {
      resolveInstance = resolve;
      rejectInstance = reject;
    }),
    initStartedAt: Date.now(),
  };
  activeController = controller;
  const isCurrent = () => activeController === controller;
  let markErrored!: () => void;
  const errored = new Promise<void>((resolve) => {
    markErrored = resolve;
  });
  try {
    logger.info("[captcha] aliyun sdk init start", {
      configKey,
      mode: config.mode ?? "popup",
      language: config.language ?? null,
      hasCaptchaLogoImg: !!(config.captchaLogoImg ?? DEFAULT_CAPTCHA_LOGO),
    });
    diagnostics.stage("sdk_init");
    const initialization: Promise<unknown> | undefined = initAliyunCaptcha({
      SceneId: config.sceneId as string,
      region: config.region as string,
      prefix: config.prefix as string,
      mode: config.mode ?? "popup",
      language: config.language,
      captchaLogoImg: config.captchaLogoImg ?? DEFAULT_CAPTCHA_LOGO,
      showErrorTip: false,
      element: `#${CAPTCHA_MOUNT_ELEMENT_ID}`,
      button: buttonSelector,
      getInstance(instance) {
        diagnostics.callback("getInstance", isCurrent(), activeController?.diagnostics.id);
        if (isCurrent()) {
          logger.info("[captcha] aliyun sdk instance ready", {
            configKey,
            hasShow: typeof instance.show === "function",
            hasStartTracelessVerification:
              typeof instance.startTracelessVerification === "function",
          });
          resolveInstance(instance);
        }
      },
      success(captchaVerifyParam) {
        diagnostics.callback("success", isCurrent(), activeController?.diagnostics.id);
        if (!isCurrent()) return;
        debugCaptcha("sdk.success", { paramLength: captchaVerifyParam.length });
        logger.info("[captcha] aliyun sdk success", { paramLength: captchaVerifyParam.length });
        const current = pendingAttempt;
        pendingAttempt = null;
        if (current) current.resolve(captchaVerifyParam);
      },
      fail(error) {
        diagnostics.callback("fail", isCurrent(), activeController?.diagnostics.id, error);
        if (isCurrent()) handleSdkFail(error, rejectInstance);
      },
      onError(error) {
        markErrored();
        diagnostics.callback("onError", isCurrent(), activeController?.diagnostics.id, error);
        if (isCurrent()) {
          logger.warn("[captcha] aliyun sdk onError", {
            configKey,
            ...describeSdkError(error),
          });
          if (pendingAttempt && !pendingAttempt.allowInteractive) {
            rejectPendingAttempt(new CaptchaInteractiveRequiredError());
            return;
          }
          rejectInstance(error ?? new Error("Captcha errored before instance ready."));
          rejectPendingAttempt(error ?? new Error("Captcha errored."));
        }
      },
    });
    if (initialization) {
      const completion = Promise.race([initialization, errored]).then(
        () => {},
        (error) => {
          if (isCurrent()) {
            rejectInstance(error);
            rejectPendingAttempt(error);
          }
        },
      );
      const entry: InitializingEntry = { completion };
      initializing = entry;
      void completion.then(() => {
        if (initializing === entry) initializing = null;
      });
    }
  } catch (error) {
    activeController = null;
    logger.warn("[captcha] aliyun sdk init threw", { configKey, ...describeSdkError(error) });
    throw error;
  }
  return controller;
}

async function waitForInstance(
  instancePromise: Promise<AliyunCaptchaInstance>,
  options: { configKey?: string; initStartedAt?: number; signal?: AbortSignal } = {},
): Promise<AliyunCaptchaInstance> {
  return await new Promise<AliyunCaptchaInstance>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      logger.warn("[captcha] aliyun sdk instance wait timed out", {
        configKey: options.configKey ?? null,
        timeoutMs: INSTANCE_WAIT_TIMEOUT_MS,
        elapsedSinceInitMs:
          options.initStartedAt === undefined ? null : Date.now() - options.initStartedAt,
      });
      reject(new Error(`Captcha instance timed out after ${INSTANCE_WAIT_TIMEOUT_MS}ms.`));
    }, INSTANCE_WAIT_TIMEOUT_MS);
    raceAbort(instancePromise, options.signal).then(
      (instance) => {
        window.clearTimeout(timeout);
        resolve(instance);
      },
      (error) => {
        window.clearTimeout(timeout);
        reject(error);
      },
    );
  });
}

async function waitForTriggerDelay(): Promise<void> {
  if (!scriptLoadedAt) return;
  const elapsed = Date.now() - scriptLoadedAt;
  if (elapsed >= TRIGGER_DELAY_MS) return;
  const remaining = TRIGGER_DELAY_MS - elapsed;
  await new Promise<void>((resolve) => {
    window.setTimeout(() => resolve(), remaining);
  });
}

/** 只把 SDK 实例建好，不触发验证。 */
export async function prewarmController(config: AliyunCaptchaSdkConfig): Promise<void> {
  if (typeof window > "u" || typeof document > "u") return;
  const diagnostics = createAttemptDiagnostics({ source: "prewarm" });
  try {
    await ensureController(config, diagnostics, undefined, true);
    diagnostics.end("init_dispatched");
  } catch (error) {
    diagnostics.end("error", error);
    throw error;
  }
}

export interface CaptchaVerifyOptions {
  signal?: AbortSignal;
  /** 缺省允许：无感走不通时回退到交互。 */
  allowInteractive?: boolean;
  preferInteractive?: boolean;
  timeoutMs?: number;
  onInteractiveChallenge?(): void;
  diagnosticContext?: CaptchaAttemptDiagnosticsContext;
}

/** 全局单飞的一次验证，resolve 验证码参数。 */
export async function verify(
  config: AliyunCaptchaSdkConfig,
  options: CaptchaVerifyOptions = {},
): Promise<string> {
  if (typeof window > "u" || typeof document > "u") {
    throw new Error("Captcha requires browser environment.");
  }
  if (pendingAttempt || attemptInProgress) {
    throw new Error("Captcha verification is already in progress.");
  }
  options.signal?.throwIfAborted();
  attemptInProgress = true;
  const diagnostics = createAttemptDiagnostics(options.diagnosticContext);
  let failure: unknown;
  let outcome = "success";
  const signal = options.signal;
  let controller: CaptchaController | undefined;
  let currentAttempt: PendingAttempt | null = null;
  const onAbort = () => {
    if (!controller || activeController !== controller) return;
    const attempt = pendingAttempt === currentAttempt ? currentAttempt : null;
    diagnostics.event("attempt.cancel");
    resetController();
    attempt?.reject(signal?.reason);
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const allowInteractive = options.allowInteractive !== false;
    const preferInteractive = options.preferInteractive === true;
    const timeoutMs = options.timeoutMs;
    const onInteractiveChallenge = options.onInteractiveChallenge;
    const attemptKind = preferInteractive ? "interactive" : allowInteractive ? "auto" : "traceless";
    controller = await ensureController(config, diagnostics, signal);
    if (!controller) throw new Error("Captcha SDK is unavailable.");
    diagnostics.event("controller.bound", { controllerId: controller.diagnostics.id });
    signal?.throwIfAborted();
    diagnostics.stage("trigger_delay");
    await raceAbort(waitForTriggerDelay(), signal);
    signal?.throwIfAborted();
    const bound = controller;
    const verification = new Promise<string>((resolve, reject) => {
      pendingAttempt = {
        resolve,
        reject,
        allowInteractive,
        handleDeferredFail: allowInteractive ? onInteractiveChallenge : undefined,
      };
      currentAttempt = pendingAttempt;
      const isCurrent = () => activeController === bound && pendingAttempt === currentAttempt;
      void (async () => {
        let instance: AliyunCaptchaInstance;
        try {
          diagnostics.stage("instance_wait");
          instance = await waitForInstance(bound.instancePromise, {
            configKey: bound.configKey,
            initStartedAt: bound.initStartedAt,
            signal,
          });
        } catch (error) {
          if (!isCurrent()) return;
          if (!allowInteractive) {
            rejectPendingAttempt(
              error instanceof CaptchaInteractiveRequiredError
                ? error
                : new CaptchaInteractiveRequiredError(
                    "Captcha instance was not ready for traceless verification.",
                  ),
            );
            return;
          }
          rejectPendingAttempt(error);
          return;
        }
        if (isCurrent()) {
          diagnostics.stage("verification");
          logger.info("[captcha] aliyun execute start", {
            allowInteractive,
            attemptKind,
            hasShow: typeof instance.show === "function",
            hasStartTracelessVerification:
              typeof instance.startTracelessVerification === "function",
            preferInteractive,
            timeoutMs: timeoutMs ?? null,
          });
          try {
            if (!preferInteractive && typeof instance.startTracelessVerification === "function") {
              logger.info("[captcha] aliyun start traceless verification", { attemptKind });
              instance.startTracelessVerification();
              return;
            }
            if (!allowInteractive) {
              rejectPendingAttempt(
                new CaptchaInteractiveRequiredError(
                  "Traceless verification is unavailable for this captcha instance.",
                ),
              );
              return;
            }
            if (preferInteractive) {
              onInteractiveChallenge?.();
              logger.info("[captcha] aliyun trigger button click", {
                attemptKind,
                buttonSelector: bound.buttonSelector,
              });
              bound.buttonElement.click();
              return;
            }
            logger.info("[captcha] aliyun fallback button click", {
              attemptKind,
              buttonSelector: bound.buttonSelector,
            });
            onInteractiveChallenge?.();
            bound.buttonElement.click();
          } catch (error) {
            rejectPendingAttempt(error);
          }
        }
      })();
    });
    if (timeoutMs !== undefined && timeoutMs > 0) {
      let timeoutHandle: number | undefined;
      // 这个 Promise 自身永不落定：超时只通过 rejectPendingAttempt 结束当前尝试。
      const timeout = new Promise<never>((_resolve) => {
        timeoutHandle = window.setTimeout(() => {
          if (!pendingAttempt || pendingAttempt !== currentAttempt) return;
          if (!allowInteractive && pendingAttempt.awaitingDeferredSdkSuccess) {
            debugCaptcha("traceless.timeout.skipped", {
              reason: "awaiting_deferred_sdk_success",
              timeoutMs,
            });
            return;
          }
          debugCaptcha(allowInteractive ? "interactive.timeout" : "traceless.timeout", {
            timeoutMs,
          });
          rejectPendingAttempt(
            allowInteractive
              ? new Error(`Captcha verification timed out after ${timeoutMs}ms.`)
              : new CaptchaInteractiveRequiredError(
                  `Traceless captcha timed out after ${timeoutMs}ms.`,
                ),
          );
        }, timeoutMs);
      });
      try {
        return await Promise.race([verification, timeout]);
      } catch (error) {
        pendingAttempt = null;
        throw error;
      } finally {
        if (timeoutHandle !== undefined) window.clearTimeout(timeoutHandle);
      }
    }
    return await verification;
  } catch (error) {
    failure = error;
    outcome = signal?.aborted ? "cancelled" : "error";
    pendingAttempt = null;
    throw error;
  } finally {
    diagnostics.end(outcome, failure, {
      controllerId: controller?.diagnostics.id,
      ...controller?.diagnostics.snapshot(),
    });
    signal?.removeEventListener("abort", onAbort);
    if (signal?.aborted) onAbort();
    if (controller && activeController === controller) resetController();
    attemptInProgress = false;
  }
}
